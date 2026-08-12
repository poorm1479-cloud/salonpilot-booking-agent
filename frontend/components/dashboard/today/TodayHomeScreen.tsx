"use client";

import dynamic from "next/dynamic";
import { Bell, Scissors } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import type {
  BookingAddDraft,
  BookingAddPrefill,
} from "@/components/dashboard/today/BookingAddSheet";
import { BookingFab } from "@/components/dashboard/today/BookingFab";
import {
  confirmHeldBooking,
  createBooking,
  dateFromDateKey,
  dayBoundsUtc,
  filterBookingsForDateKey,
  formatClock,
  listActiveServices,
  listBookingsInRange,
  listHeldBookings,
  nowInTimeZone,
  resolveDayWindow,
  type CalendarBooking,
  type CalendarService,
} from "@/lib/supabase/bookings";
import {
  createClient,
  listClientOptions,
  type ClientOption,
} from "@/lib/supabase/clients";
import { getSupabase } from "@/lib/supabase/client";

const BookingAddSheet = dynamic(
  () =>
    import("@/components/dashboard/today/BookingAddSheet").then((mod) => ({
      default: mod.BookingAddSheet,
    })),
  { ssr: false },
);

const MIN_GAP_FOR_SLOT = 30;

type TimelineItem =
  | { kind: "booking"; booking: CalendarBooking }
  | { kind: "gap"; startMin: number; endMin: number };

function initialsFromName(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0]!}${parts[1]![0]!}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "?";
}

function statusMeta(booking: CalendarBooking, nowMin: number) {
  if (booking.endMin <= nowMin) {
    return {
      label: "Done",
      bar: "completed" as const,
      pill: "completed" as const,
      done: true,
    };
  }
  if (booking.status === "held") {
    return {
      label: "Pending",
      bar: "pending" as const,
      pill: "pending" as const,
      done: false,
    };
  }
  if (booking.startMin <= nowMin) {
    return {
      label: "Now",
      bar: "upcoming" as const,
      pill: "confirmed" as const,
      done: false,
    };
  }
  return {
    label: "Confirmed",
    bar: "confirmed" as const,
    pill: "confirmed" as const,
    done: false,
  };
}

function greetingForMinutes(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  if (hour < 12) {
    return "Good morning";
  }
  if (hour < 17) {
    return "Good afternoon";
  }
  return "Good evening";
}

function relativeStartLabel(startMin: number, nowMin: number): string {
  const diff = startMin - nowMin;
  if (diff <= 0) {
    return "now";
  }
  if (diff < 60) {
    return `in ${diff} min`;
  }
  const hours = Math.floor(diff / 60);
  const mins = diff % 60;
  if (mins === 0) {
    return `in ${hours} hr`;
  }
  return `in ${hours} hr ${mins} min`;
}

function formatPendingWhen(
  booking: CalendarBooking,
  todayDateKey: string,
): string {
  const time = formatClock(booking.startMin);
  if (booking.dateKey === todayDateKey) {
    return `Today · ${time}`;
  }
  const label = dateFromDateKey(booking.dateKey).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return `${label} · ${time}`;
}

function buildUpcomingTimeline(
  upcoming: CalendarBooking[],
  dayEndMin: number,
): TimelineItem[] {
  const items: TimelineItem[] = [];
  let cursor: number | null = null;

  for (const booking of upcoming) {
    if (cursor !== null && booking.startMin - cursor >= MIN_GAP_FOR_SLOT) {
      items.push({ kind: "gap", startMin: cursor, endMin: booking.startMin });
    }
    items.push({ kind: "booking", booking });
    cursor = booking.endMin;
  }

  if (cursor !== null && dayEndMin - cursor >= MIN_GAP_FOR_SLOT) {
    items.push({ kind: "gap", startMin: cursor, endMin: dayEndMin });
  }

  return items;
}

export function TodayHomeScreen() {
  const {
    tenantId,
    timezone,
    businessHours,
  } = useDashboard();
  const supabase = getSupabase();

  const [bookings, setBookings] = useState<CalendarBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [detail, setDetail] = useState<CalendarBooking | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [pendingBookings, setPendingBookings] = useState<CalendarBooking[]>([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [notifError, setNotifError] = useState<string | null>(null);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetPrefill, setSheetPrefill] = useState<BookingAddPrefill | null>(
    null,
  );
  const [sheetSaving, setSheetSaving] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [sheetServices, setSheetServices] = useState<CalendarService[]>([]);
  const [sheetClients, setSheetClients] = useState<ClientOption[]>([]);
  const [sheetOptionsLoading, setSheetOptionsLoading] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick((n) => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const now = useMemo(() => {
    void nowTick;
    return nowInTimeZone(timezone);
  }, [timezone, nowTick]);

  const todayDate = useMemo(
    () => dateFromDateKey(now.dateKey),
    [now.dateKey],
  );

  const dateLabel = todayDate.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      setError("Supabase is not configured.");
      return;
    }
    if (!tenantId) {
      setLoading(false);
      setBookings([]);
      setPendingBookings([]);
      setError("No salon found for this account.");
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    void (async () => {
      try {
        const bounds = dayBoundsUtc(now.dateKey);
        const [all, held] = await Promise.all([
          listBookingsInRange(
            supabase,
            tenantId,
            bounds.fromIso,
            bounds.toIso,
            timezone,
          ),
          listHeldBookings(supabase, tenantId, timezone, bounds.fromIso),
        ]);
        const today = filterBookingsForDateKey(all, now.dateKey);

        if (!cancelled) {
          setBookings(today);
          setPendingBookings(held);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setBookings([]);
          setPendingBookings([]);
          setError(
            err instanceof Error ? err.message : "Failed to load today",
          );
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [supabase, tenantId, timezone, now.dateKey]);

  useEffect(() => {
    if (!notifOpen || !supabase || !tenantId) {
      return;
    }

    let cancelled = false;
    setPendingLoading(true);
    setNotifError(null);

    void (async () => {
      try {
        const bounds = dayBoundsUtc(now.dateKey);
        const held = await listHeldBookings(
          supabase,
          tenantId,
          timezone,
          bounds.fromIso,
        );
        if (!cancelled) {
          setPendingBookings(held);
          setPendingLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setNotifError(
            err instanceof Error
              ? err.message
              : "Failed to load pending bookings",
          );
          setPendingLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [notifOpen, supabase, tenantId, timezone, now.dateKey]);

  useEffect(() => {
    if (!sheetOpen || !supabase || !tenantId) {
      return;
    }

    let cancelled = false;
    setSheetOptionsLoading(true);
    setSheetError(null);

    void (async () => {
      try {
        const [services, clients] = await Promise.all([
          listActiveServices(supabase, tenantId),
          listClientOptions(supabase, tenantId),
        ]);
        if (!cancelled) {
          setSheetServices(services);
          setSheetClients(clients);
          setSheetOptionsLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setSheetServices([]);
          setSheetClients([]);
          setSheetOptionsLoading(false);
          setSheetError(
            err instanceof Error
              ? err.message
              : "Failed to load booking options",
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sheetOpen, supabase, tenantId]);

  const dayWindow = useMemo(
    () => resolveDayWindow(businessHours, todayDate),
    [businessHours, todayDate],
  );

  const completed = useMemo(
    () => bookings.filter((b) => b.endMin <= now.minutes),
    [bookings, now.minutes],
  );

  const upcoming = useMemo(
    () => bookings.filter((b) => b.endMin > now.minutes),
    [bookings, now.minutes],
  );

  const pendingCount = pendingBookings.length;

  const todayPendingCount = useMemo(
    () => upcoming.filter((b) => b.status === "held").length,
    [upcoming],
  );

  const confirmedCount = useMemo(
    () =>
      bookings.filter(
        (b) => b.status === "confirmed" && b.endMin > now.minutes,
      ).length,
    [bookings, now.minutes],
  );

  const nextUp = upcoming[0] ?? null;

  const upcomingTimeline = useMemo(
    () => buildUpcomingTimeline(upcoming, dayWindow.dayEndMin),
    [upcoming, dayWindow.dayEndMin],
  );

  const sheetDayWindow = useMemo(() => {
    if (!sheetPrefill) {
      return dayWindow;
    }
    return resolveDayWindow(
      businessHours,
      dateFromDateKey(sheetPrefill.dateKey),
    );
  }, [sheetPrefill, businessHours, dayWindow]);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 1800);
  }

  async function handleConfirmPending(booking: CalendarBooking) {
    if (!supabase || !tenantId) {
      setNotifError("No salon found for this account.");
      return;
    }
    setConfirmingId(booking.id);
    setNotifError(null);
    try {
      const confirmed = await confirmHeldBooking(
        supabase,
        tenantId,
        timezone,
        booking.id,
      );
      setPendingBookings((prev) => prev.filter((row) => row.id !== booking.id));
      if (confirmed.dateKey === now.dateKey) {
        setBookings((prev) => {
          const without = prev.filter((row) => row.id !== confirmed.id);
          return [...without, confirmed].sort(
            (a, b) => a.startMin - b.startMin,
          );
        });
      }
      flash(`Confirmed ${confirmed.clientName}`);
    } catch (err) {
      setNotifError(
        err instanceof Error ? err.message : "Failed to confirm booking",
      );
    } finally {
      setConfirmingId(null);
    }
  }

  function openAddSheet(startMin: number) {
    if (!tenantId) {
      flash("No salon found for this account.");
      return;
    }
    setSheetError(null);
    setSheetPrefill({ dateKey: now.dateKey, startMin });
    setSheetOpen(true);
  }

  async function handleAddBooking(draft: BookingAddDraft) {
    if (!supabase || !tenantId) {
      setSheetError("No salon found for this account.");
      return;
    }

    setSheetSaving(true);
    setSheetError(null);

    try {
      let customerId = draft.customerId;
      if (draft.customerMode === "new") {
        const created = await createClient(supabase, tenantId, {
          name: draft.newClientName,
          phone: draft.newClientPhone,
        });
        customerId = created.id;
        setSheetClients((prev) => {
          if (prev.some((row) => row.id === created.id)) {
            return prev;
          }
          return [
            ...prev,
            {
              id: created.id,
              name: created.name,
              phone: created.phone,
            },
          ].sort((a, b) => a.name.localeCompare(b.name));
        });
      }

      if (!customerId) {
        throw new Error("Choose a client.");
      }

      const booking = await createBooking(supabase, tenantId, timezone, {
        serviceId: draft.serviceId,
        customerId,
        dateKey: draft.dateKey,
        startMin: draft.startMin,
      });

      if (booking.dateKey === now.dateKey) {
        setBookings((prev) => {
          const without = prev.filter((row) => row.id !== booking.id);
          return [...without, booking].sort(
            (a, b) => a.startMin - b.startMin,
          );
        });
      }

      setSheetOpen(false);
      setSheetPrefill(null);
      flash(`Booked ${booking.clientName}`);
    } catch (err) {
      setSheetError(
        err instanceof Error ? err.message : "Failed to create booking",
      );
    } finally {
      setSheetSaving(false);
    }
  }

  return (
    <div className="sp-screen sp-screen-today-home">
      <header className="sp-today-home-bar">
        <div className="sp-today-home-heading">
          <h1>{greetingForMinutes(now.minutes)}</h1>
          <p>{dateLabel}</p>
        </div>
        <div className="sp-today-home-actions">
          <button
            type="button"
            className="sp-today-home-icon-btn"
            aria-label={
              pendingCount > 0
                ? `${pendingCount} pending bookings`
                : "Notifications"
            }
            aria-expanded={notifOpen}
            onClick={() => setNotifOpen(true)}
          >
            <Bell size={18} strokeWidth={2} aria-hidden />
            {pendingCount > 0 ? (
              <span className="sp-today-home-badge">{pendingCount}</span>
            ) : null}
          </button>
        </div>
      </header>

      {loading ? (
        <p className="sp-timeline-status">Loading today…</p>
      ) : error ? (
        <p className="sp-timeline-status is-error">{error}</p>
      ) : (
        <>
          <div className="sp-today-home-layout">
            <div className="sp-today-summary-row">
              <div className="sp-today-summary-card is-emphasis">
                <p className="sp-today-summary-value is-accent">
                  {bookings.length}
                </p>
                <p className="sp-today-summary-label">Appointments</p>
              </div>
              <div className="sp-today-summary-card">
                <p className="sp-today-summary-value is-success">
                  {confirmedCount}
                </p>
                <p className="sp-today-summary-label">Confirmed</p>
              </div>
              <div className="sp-today-summary-card">
                <p className="sp-today-summary-value is-warning">
                  {todayPendingCount}
                </p>
                <p className="sp-today-summary-label">Pending</p>
              </div>
              <div className="sp-today-summary-card">
                <p className="sp-today-summary-value is-muted">
                  {completed.length}
                </p>
                <p className="sp-today-summary-label">Completed</p>
              </div>
            </div>

            <div className="sp-today-home-main">
              <section className="sp-today-home-panel is-next">
                <div className="sp-today-section-header">
                  <span className="sp-today-section-title">Next up</span>
                </div>
                {nextUp ? (
                  <button
                    type="button"
                    className="sp-today-next-up"
                    onClick={() => setDetail(nextUp)}
                  >
                    <span className="sp-today-next-up-icon" aria-hidden>
                      <Scissors size={18} strokeWidth={2} />
                    </span>
                    <span className="sp-today-next-up-info">
                      <span className="sp-today-next-up-label">Guest</span>
                      <span className="sp-today-next-up-name">
                        {nextUp.clientName}
                      </span>
                      <span className="sp-today-next-up-detail">
                        {nextUp.serviceName} ·{" "}
                        {relativeStartLabel(nextUp.startMin, now.minutes)}
                      </span>
                    </span>
                    <span className="sp-today-next-up-time">
                      {formatClock(nextUp.startMin).replace(/ (AM|PM)/, "")}
                    </span>
                  </button>
                ) : (
                  <div className="sp-today-next-up is-empty" role="status">
                    <span className="sp-today-next-up-info">
                      <span className="sp-today-next-up-name">
                        No guests waiting
                      </span>
                      <span className="sp-today-next-up-detail">
                        You’re clear until the next booking
                      </span>
                    </span>
                  </div>
                )}
              </section>

              <section className="sp-today-home-panel is-upcoming">
                <div className="sp-today-section-header">
                  <span className="sp-today-section-title">Upcoming</span>
                </div>

                <div className="sp-today-appt-list">
                  {upcoming.length === 0 ? (
                    <p className="sp-today-empty-copy">
                      No upcoming appointments
                    </p>
                  ) : (
                    upcomingTimeline.map((item) => {
                      if (item.kind === "gap") {
                        return (
                          <button
                            key={`gap-${item.startMin}`}
                            type="button"
                            className="sp-today-empty-slot"
                            onClick={() => openAddSheet(item.startMin)}
                          >
                            {formatClock(item.startMin)} — Available slot
                          </button>
                        );
                      }

                      const booking = item.booking;
                      const meta = statusMeta(booking, now.minutes);
                      const duration = booking.endMin - booking.startMin;
                      const held = booking.status === "held";
                      return (
                        <button
                          key={booking.id}
                          type="button"
                          className={`sp-today-tone-card is-${booking.tone}${held ? " is-held" : ""}`}
                          onClick={() => setDetail(booking)}
                        >
                          <span className="sp-today-tone-card-main">
                            <span className="sp-today-tone-card-name">
                              {booking.clientName}
                            </span>
                            <span className="sp-today-tone-card-service">
                              {booking.serviceName}
                            </span>
                          </span>
                          <span className="sp-today-tone-card-meta">
                            <span className="sp-today-tone-card-time">
                              {formatClock(booking.startMin)}
                            </span>
                            <span className="sp-today-tone-card-sub">
                              {duration} min · {meta.label}
                            </span>
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </section>
            </div>
          </div>

          {completed.length > 0 ? (
            <div className="sp-today-completed">
              <div className="sp-today-section-header">
                <span className="sp-today-section-title">Completed</span>
              </div>
              <div className="sp-today-appt-list">
                {completed.map((booking) => {
                  const duration = booking.endMin - booking.startMin;
                  return (
                    <button
                      key={booking.id}
                      type="button"
                      className="sp-today-appt-card is-done"
                      onClick={() => setDetail(booking)}
                    >
                      <span
                        className="sp-today-appt-bar is-completed"
                        aria-hidden
                      />
                      <span className="sp-today-appt-body">
                        <span
                          className="sp-today-appt-avatar is-muted"
                          aria-hidden
                        >
                          {initialsFromName(booking.clientName)}
                        </span>
                        <span className="sp-today-appt-details">
                          <span className="sp-today-appt-name">
                            {booking.clientName}
                          </span>
                          <span className="sp-today-appt-service">
                            {booking.serviceName}
                          </span>
                        </span>
                        <span className="sp-today-appt-right">
                          <span className="sp-today-appt-time">
                            {formatClock(booking.startMin)}
                          </span>
                          <span className="sp-today-appt-duration">
                            {duration} min
                          </span>
                          <span className="sp-today-appt-status is-completed">
                            Done
                          </span>
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </>
      )}

      {!sheetOpen ? (
        <BookingFab
          onClick={() =>
            openAddSheet(Math.max(now.minutes, dayWindow.dayStartMin))
          }
        />
      ) : null}

      <BookingAddSheet
        open={sheetOpen}
        saving={sheetSaving}
        error={sheetError}
        prefill={sheetPrefill}
        services={sheetServices}
        clients={sheetClients}
        loadingOptions={sheetOptionsLoading}
        dayStartMin={sheetDayWindow.dayStartMin}
        dayEndMin={sheetDayWindow.dayEndMin}
        onClose={() => {
          if (!sheetSaving) {
            setSheetOpen(false);
            setSheetPrefill(null);
            setSheetError(null);
          }
        }}
        onSubmit={handleAddBooking}
      />

      {notifOpen ? (
        <div
          className="sp-today-modal-overlay"
          role="presentation"
          onClick={() => setNotifOpen(false)}
        >
          <div
            className="sp-today-modal-sheet sp-today-notif-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Notifications"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sp-today-modal-handle" aria-hidden />
            <div className="sp-today-notif-header">
              <h2 className="sp-today-modal-title">Notifications</h2>
              {pendingCount > 0 ? (
                <span className="sp-today-notif-count">{pendingCount} pending</span>
              ) : null}
            </div>

            {pendingLoading ? (
              <p className="sp-today-empty-copy">Loading…</p>
            ) : notifError ? (
              <p className="sp-timeline-status is-error">{notifError}</p>
            ) : pendingBookings.length === 0 ? (
              <p className="sp-today-empty-copy">No pending booking requests</p>
            ) : (
              <ul className="sp-today-notif-list">
                {pendingBookings.map((booking) => (
                  <li key={booking.id} className="sp-today-notif-item">
                    <div className="sp-today-notif-item-top">
                      <span className="sp-today-notif-badge">Pending</span>
                      <span className="sp-today-notif-when">
                        {formatPendingWhen(booking, now.dateKey)}
                      </span>
                    </div>
                    <p className="sp-today-notif-name">{booking.clientName}</p>
                    <p className="sp-today-notif-detail">
                      {booking.serviceName} · {booking.endMin - booking.startMin}{" "}
                      min
                    </p>
                    <div className="sp-today-notif-actions">
                      <button
                        type="button"
                        className="sp-today-modal-btn is-primary"
                        disabled={confirmingId === booking.id}
                        onClick={() => void handleConfirmPending(booking)}
                      >
                        {confirmingId === booking.id ? "Confirming…" : "Confirm"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}

      {detail ? (
        <div
          className="sp-today-modal-overlay"
          role="presentation"
          onClick={() => setDetail(null)}
        >
          <div
            className="sp-today-modal-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Appointment detail"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sp-today-modal-handle" aria-hidden />
            <h2 className="sp-today-modal-title">{detail.clientName}</h2>
            <p className="sp-today-modal-sub">
              {detail.serviceName} · Today {formatClock(detail.startMin)}
            </p>
            <div className="sp-today-modal-row">
              <span>Duration</span>
              <span>{detail.endMin - detail.startMin} min</span>
            </div>
            <div className="sp-today-modal-row">
              <span>Status</span>
              <span
                className={
                  detail.endMin <= now.minutes
                    ? "is-muted"
                    : detail.status === "held"
                      ? "is-warning"
                      : "is-success"
                }
              >
                {statusMeta(detail, now.minutes).label}
              </span>
            </div>
            <div className="sp-today-modal-actions">
              {detail.status === "held" ? (
                <button
                  type="button"
                  className="sp-today-modal-btn is-primary"
                  disabled={confirmingId === detail.id}
                  onClick={() => {
                    void (async () => {
                      if (!supabase || !tenantId) {
                        setNotifError("No salon found for this account.");
                        return;
                      }
                      setConfirmingId(detail.id);
                      setNotifError(null);
                      try {
                        const confirmed = await confirmHeldBooking(
                          supabase,
                          tenantId,
                          timezone,
                          detail.id,
                        );
                        setPendingBookings((prev) =>
                          prev.filter((row) => row.id !== detail.id),
                        );
                        if (confirmed.dateKey === now.dateKey) {
                          setBookings((prev) => {
                            const without = prev.filter(
                              (row) => row.id !== confirmed.id,
                            );
                            return [...without, confirmed].sort(
                              (a, b) => a.startMin - b.startMin,
                            );
                          });
                        }
                        setDetail(null);
                        flash(`Confirmed ${confirmed.clientName}`);
                      } catch (err) {
                        flash(
                          err instanceof Error
                            ? err.message
                            : "Failed to confirm booking",
                        );
                      } finally {
                        setConfirmingId(null);
                      }
                    })();
                  }}
                >
                  {confirmingId === detail.id ? "Confirming…" : "Confirm booking"}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="sp-today-modal-btn is-outline"
                    onClick={() => {
                      setDetail(null);
                      flash("Messaging soon");
                    }}
                  >
                    Message
                  </button>
                  <button
                    type="button"
                    className="sp-today-modal-btn is-primary"
                    onClick={() => {
                      setDetail(null);
                      flash("Check in soon");
                    }}
                  >
                    Check in
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {toast && !sheetOpen && !notifOpen ? (
        <div className="sp-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
