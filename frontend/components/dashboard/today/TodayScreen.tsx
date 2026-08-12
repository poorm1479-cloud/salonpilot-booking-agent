"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";

import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import type {
  BookingAddDraft,
  BookingAddPrefill,
} from "@/components/dashboard/today/BookingAddSheet";
import { BookingFab } from "@/components/dashboard/today/BookingFab";
import { DateHeader } from "@/components/dashboard/today/DateHeader";
import { MonthView } from "@/components/dashboard/today/MonthView";
import { ThreeDayView } from "@/components/dashboard/today/ThreeDayView";
import {
  ViewToggle,
  type CalendarViewMode,
} from "@/components/dashboard/today/ViewToggle";
import {
  WeekStrip,
  buildMonthStrip,
} from "@/components/dashboard/today/WeekStrip";
import {
  aggregateDayMeta,
  createBooking,
  dateFromDateKey,
  dateKeyFromLocalDate,
  filterBookingsForDateKey,
  formatClock,
  listActiveServices,
  listBookingsInRange,
  monthBoundsUtc,
  nowInTimeZone,
  resolveDayWindow,
  timelineCanvasBounds,
  updateBookingTime,
  type CalendarBooking,
  type CalendarService,
  type DayWindow,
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

function startOfDay(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addDays(date: Date, days: number) {
  const next = startOfDay(date);
  next.setDate(next.getDate() + days);
  return next;
}

function formatMonthLabel(date: Date) {
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
  });
}

function formatDaySummary(date: Date, count: number) {
  const label = date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    weekday: "long",
  });
  const apptLabel = count === 1 ? "appointment" : "appointments";
  return `${label} · ${count} ${apptLabel}`;
}

function shortDate(date: Date) {
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function threeDayAnchor(centeredOn: Date) {
  return addDays(centeredOn, -1);
}

export function TodayScreen() {
  const { tenantId: bootTenantId, timezone: bootTimezone, businessHours: bootBusinessHours } =
    useDashboard();
  const supabase = getSupabase();

  const [selectedDate, setSelectedDate] = useState(() => startOfDay());
  const [viewMonth, setViewMonth] = useState(() => startOfMonth(new Date()));
  const [threeDayStart, setThreeDayStart] = useState(() =>
    threeDayAnchor(startOfDay()),
  );
  const [viewMode, setViewMode] = useState<CalendarViewMode>("day");
  const [toast, setToast] = useState<string | null>(null);

  const [timezone, setTimezone] = useState(bootTimezone);
  const [businessHours, setBusinessHours] = useState<Record<
    string,
    unknown
  > | null>(bootBusinessHours);
  const [tenantId, setTenantId] = useState<string | null>(bootTenantId);
  const [monthBookings, setMonthBookings] = useState<CalendarBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(0);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetPrefill, setSheetPrefill] = useState<BookingAddPrefill | null>(
    null,
  );
  const [sheetSaving, setSheetSaving] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [sheetServices, setSheetServices] = useState<CalendarService[]>([]);
  const [sheetClients, setSheetClients] = useState<ClientOption[]>([]);
  const [sheetOptionsLoading, setSheetOptionsLoading] = useState(false);

  const selectedKey = dateKeyFromLocalDate(selectedDate);
  const selectedMonthKey = `${selectedDate.getFullYear()}-${selectedDate.getMonth()}`;
  const viewMonthKey = `${viewMonth.getFullYear()}-${viewMonth.getMonth()}`;
  const threeDayMonthKey = `${threeDayStart.getFullYear()}-${threeDayStart.getMonth()}`;
  const threeDayPeekStartMonthKey = (() => {
    const peek = addDays(threeDayStart, -1);
    return `${peek.getFullYear()}-${peek.getMonth()}`;
  })();
  const threeDayEndMonthKey = (() => {
    const end = addDays(threeDayStart, 3);
    return `${end.getFullYear()}-${end.getMonth()}`;
  })();
  const dayPeekPrevMonthKey = (() => {
    const peek = addDays(selectedDate, -1);
    return `${peek.getFullYear()}-${peek.getMonth()}`;
  })();
  const dayPeekNextMonthKey = (() => {
    const peek = addDays(selectedDate, 1);
    return `${peek.getFullYear()}-${peek.getMonth()}`;
  })();

  useEffect(() => {
    const id = window.setInterval(() => setNowTick((n) => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const now = useMemo(() => {
    void nowTick;
    return nowInTimeZone(timezone);
  }, [timezone, nowTick]);

  const isToday = selectedKey === now.dateKey;

  const viewingToday = useMemo(() => {
    if (viewMode === "3day") {
      return [0, 1, 2].some(
        (offset) =>
          dateKeyFromLocalDate(addDays(threeDayStart, offset)) === now.dateKey,
      );
    }
    if (viewMode === "month") {
      const todayDate = dateFromDateKey(now.dateKey);
      return (
        viewMonth.getFullYear() === todayDate.getFullYear() &&
        viewMonth.getMonth() === todayDate.getMonth()
      );
    }
    return selectedKey === now.dateKey;
  }, [viewMode, threeDayStart, viewMonth, selectedKey, now.dateKey]);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      setError("Supabase is not configured.");
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    void (async () => {
      try {
        const nextTenantId =
          bootTenantId ??
          null;
        if (!nextTenantId) {
          if (!cancelled) {
            setTenantId(null);
            setMonthBookings([]);
            setError("No salon found for this account.");
            setLoading(false);
          }
          return;
        }

        if (bootTimezone) {
          setTimezone(bootTimezone);
        }
        if (bootBusinessHours !== undefined) {
          setBusinessHours(bootBusinessHours);
        }

        const monthKeys = new Set([
          viewMonthKey,
          selectedMonthKey,
          threeDayMonthKey,
          threeDayPeekStartMonthKey,
          threeDayEndMonthKey,
          dayPeekPrevMonthKey,
          dayPeekNextMonthKey,
        ]);
        const bounds = [...monthKeys].map((key) => {
          const [year, monthIndex] = key.split("-").map(Number);
          return monthBoundsUtc(new Date(year!, monthIndex!, 1));
        });
        const fromIso = bounds.reduce(
          (min, bound) => (bound.fromIso < min ? bound.fromIso : min),
          bounds[0]!.fromIso,
        );
        const toIso = bounds.reduce(
          (max, bound) => (bound.toIso > max ? bound.toIso : max),
          bounds[0]!.toIso,
        );
        const bookings = await listBookingsInRange(
          supabase,
          nextTenantId,
          fromIso,
          toIso,
          bootTimezone || timezone,
        );

        if (!cancelled) {
          setTenantId(nextTenantId);
          setMonthBookings(bookings);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setTenantId(null);
          setMonthBookings([]);
          setError(
            err instanceof Error ? err.message : "Failed to load calendar",
          );
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    bootBusinessHours,
    bootTenantId,
    bootTimezone,
    supabase,
    timezone,
    viewMonthKey,
    selectedMonthKey,
    threeDayMonthKey,
    threeDayPeekStartMonthKey,
    threeDayEndMonthKey,
    dayPeekPrevMonthKey,
    dayPeekNextMonthKey,
  ]);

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

  const metaByDateKey = useMemo(
    () => aggregateDayMeta(monthBookings),
    [monthBookings],
  );

  const monthStripDays = useMemo(
    () => buildMonthStrip(selectedDate, now.dateKey, metaByDateKey),
    [selectedDate, now.dateKey, metaByDateKey],
  );

  const dayBookings = useMemo(
    () => filterBookingsForDateKey(monthBookings, selectedKey),
    [monthBookings, selectedKey],
  );

  /** Visible day plus one peek on each side for swipe. */
  const dayBookingsByDateKey = useMemo(() => {
    const map: Record<string, CalendarBooking[]> = {};
    for (const offset of [-1, 0, 1]) {
      const key = dateKeyFromLocalDate(addDays(selectedDate, offset));
      map[key] = filterBookingsForDateKey(monthBookings, key);
    }
    return map;
  }, [selectedDate, monthBookings]);

  const dayWindow = useMemo(
    () => resolveDayWindow(businessHours, selectedDate),
    [businessHours, selectedDate],
  );

  const timelineCanvas = useMemo(() => timelineCanvasBounds(), []);

  const dayOperatingWindowsByDateKey = useMemo(() => {
    const map: Record<string, DayWindow> = {};
    for (const offset of [-1, 0, 1]) {
      const day = addDays(selectedDate, offset);
      const key = dateKeyFromLocalDate(day);
      map[key] = resolveDayWindow(businessHours, day);
    }
    return map;
  }, [selectedDate, businessHours]);

  const dayNowMin = [-1, 0, 1].some(
    (offset) =>
      dateKeyFromLocalDate(addDays(selectedDate, offset)) === now.dateKey,
  )
    ? now.minutes
    : null;

  /** Visible 3 days plus one peek on each side for column slide. */
  const threeBookingsByDateKey = useMemo(() => {
    const map: Record<string, CalendarBooking[]> = {};
    for (const offset of [-1, 0, 1, 2, 3]) {
      const key = dateKeyFromLocalDate(addDays(threeDayStart, offset));
      map[key] = filterBookingsForDateKey(monthBookings, key);
    }
    return map;
  }, [threeDayStart, monthBookings]);

  const threeOperatingWindowsByDateKey = useMemo(() => {
    const map: Record<string, DayWindow> = {};
    for (const offset of [-1, 0, 1, 2, 3]) {
      const day = addDays(threeDayStart, offset);
      const key = dateKeyFromLocalDate(day);
      map[key] = resolveDayWindow(businessHours, day);
    }
    return map;
  }, [threeDayStart, businessHours]);

  const threeNowMin = [-1, 0, 1, 2, 3].some(
    (offset) =>
      dateKeyFromLocalDate(addDays(threeDayStart, offset)) === now.dateKey,
  )
    ? now.minutes
    : null;

  const navLabel = useMemo(() => {
    if (viewMode === "3day") {
      const end = addDays(threeDayStart, 2);
      return `${shortDate(threeDayStart)} – ${shortDate(end)}`;
    }
    const source = viewMode === "month" ? viewMonth : selectedDate;
    return formatMonthLabel(source);
  }, [viewMode, threeDayStart, viewMonth, selectedDate]);

  const daySummary = useMemo(
    () => formatDaySummary(selectedDate, dayBookings.length),
    [selectedDate, dayBookings.length],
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

  function selectDate(date: Date) {
    const next = startOfDay(date);
    setSelectedDate(next);
    setViewMonth(startOfMonth(next));
    if (viewMode === "3day") {
      setThreeDayStart(threeDayAnchor(next));
    }
  }

  function goToToday() {
    const today = dateFromDateKey(now.dateKey);
    setSelectedDate(today);
    setViewMonth(startOfMonth(today));
    setThreeDayStart(threeDayAnchor(today));
  }

  function shiftSelectedDate(delta: number) {
    setSelectedDate((prev) => {
      const next = startOfDay(addDays(prev, delta));
      setViewMonth(startOfMonth(next));
      if (viewMode === "3day") {
        setThreeDayStart(threeDayAnchor(next));
      }
      return next;
    });
  }

  function handleViewChange(next: CalendarViewMode) {
    setViewMode(next);
    if (next === "3day") {
      setThreeDayStart(threeDayAnchor(selectedDate));
    }
    if (next === "month") {
      setViewMonth(startOfMonth(selectedDate));
    }
  }

  function navPrev() {
    if (viewMode === "3day") {
      const nextStart = addDays(threeDayStart, -1);
      setThreeDayStart(nextStart);
      setSelectedDate(addDays(nextStart, 1));
      setViewMonth(startOfMonth(addDays(nextStart, 1)));
      return;
    }
    if (viewMode === "month") {
      const next = new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1);
      setViewMonth(next);
      setSelectedDate(next);
      return;
    }
    const next = new Date(
      selectedDate.getFullYear(),
      selectedDate.getMonth() - 1,
      1,
    );
    setSelectedDate(next);
    setViewMonth(startOfMonth(next));
  }

  function navNext() {
    if (viewMode === "3day") {
      const nextStart = addDays(threeDayStart, 1);
      setThreeDayStart(nextStart);
      setSelectedDate(addDays(nextStart, 1));
      setViewMonth(startOfMonth(addDays(nextStart, 1)));
      return;
    }
    if (viewMode === "month") {
      const next = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1);
      setViewMonth(next);
      setSelectedDate(next);
      return;
    }
    const next = new Date(
      selectedDate.getFullYear(),
      selectedDate.getMonth() + 1,
      1,
    );
    setSelectedDate(next);
    setViewMonth(startOfMonth(next));
  }

  function openAddSheet(startMin: number, dateKey = selectedKey) {
    if (!tenantId) {
      flash("No salon found for this account.");
      return;
    }
    setSheetError(null);
    setSheetPrefill({ dateKey, startMin });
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

      setMonthBookings((prev) => {
        const without = prev.filter((row) => row.id !== booking.id);
        return [...without, booking].sort((a, b) => {
          if (a.dateKey !== b.dateKey) {
            return a.dateKey.localeCompare(b.dateKey);
          }
          return a.startMin - b.startMin;
        });
      });

      const nextDate = dateFromDateKey(draft.dateKey);
      setSelectedDate(startOfDay(nextDate));
      setViewMonth(startOfMonth(nextDate));
      setThreeDayStart(threeDayAnchor(nextDate));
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

  async function handleBookingMove(
    booking: CalendarBooking,
    next: { dateKey: string; startMin: number },
  ) {
    if (!supabase || !tenantId) {
      flash("No salon found for this account.");
      return;
    }
    if (
      booking.dateKey === next.dateKey &&
      booking.startMin === next.startMin
    ) {
      return;
    }

    const durationMinutes = Math.max(booking.endMin - booking.startMin, 5);
    const optimistic: CalendarBooking = {
      ...booking,
      dateKey: next.dateKey,
      startMin: next.startMin,
      endMin: next.startMin + durationMinutes,
    };

    setMonthBookings((prev) => {
      const without = prev.filter((row) => row.id !== booking.id);
      return [...without, optimistic].sort((a, b) => {
        if (a.dateKey !== b.dateKey) {
          return a.dateKey.localeCompare(b.dateKey);
        }
        return a.startMin - b.startMin;
      });
    });

    try {
      const updated = await updateBookingTime(supabase, tenantId, timezone, {
        bookingId: booking.id,
        dateKey: next.dateKey,
        startMin: next.startMin,
        durationMinutes,
      });
      setMonthBookings((prev) => {
        const without = prev.filter((row) => row.id !== updated.id);
        return [...without, updated].sort((a, b) => {
          if (a.dateKey !== b.dateKey) {
            return a.dateKey.localeCompare(b.dateKey);
          }
          return a.startMin - b.startMin;
        });
      });
      flash(`Moved ${updated.clientName} · ${formatClock(updated.startMin)}`);
    } catch (err) {
      setMonthBookings((prev) => {
        const without = prev.filter((row) => row.id !== booking.id);
        return [...without, booking].sort((a, b) => {
          if (a.dateKey !== b.dateKey) {
            return a.dateKey.localeCompare(b.dateKey);
          }
          return a.startMin - b.startMin;
        });
      });
      flash(
        err instanceof Error ? err.message : "Failed to move booking",
      );
    }
  }

  const fabDefaultStart =
    isToday
      ? Math.max(now.minutes, dayWindow.dayStartMin)
      : dayWindow.dayStartMin;

  return (
    <div className="sp-screen sp-screen-today">
      <div className="sp-today-sticky">
        <DateHeader
          monthLabel={navLabel}
          isToday={viewingToday}
          onToday={goToToday}
          viewToggle={
            <ViewToggle value={viewMode} onChange={handleViewChange} />
          }
        />
        {viewMode === "day" ? (
          <>
            <WeekStrip days={monthStripDays} onSelect={selectDate} />
            <p className="sp-cal-day-summary">{daySummary}</p>
          </>
        ) : null}
      </div>

      <div
        className={`sp-today-scroll${viewMode === "month" ? " is-month" : ""}`}
      >
        {loading ? (
          <p className="sp-timeline-status">Loading schedule…</p>
        ) : error ? (
          <p className="sp-timeline-status is-error">{error}</p>
        ) : viewMode === "day" ? (
          <ThreeDayView
            variant="day"
            startDate={selectedDate}
            bookingsByDateKey={dayBookingsByDateKey}
            operatingWindowsByDateKey={dayOperatingWindowsByDateKey}
            dayStartMin={timelineCanvas.dayStartMin}
            dayEndMin={timelineCanvas.dayEndMin}
              todayKey={now.dateKey}
              nowMin={dayNowMin}
              onBookingClick={(booking) =>
                flash(`Booking detail · ${booking.clientName} (soon)`)
              }
              onSlotClick={(dateKey, startMin) => openAddSheet(startMin, dateKey)}
              onBookingMove={handleBookingMove}
              onSwipePrev={() => shiftSelectedDate(-1)}
              onSwipeNext={() => shiftSelectedDate(1)}
          />
        ) : viewMode === "3day" ? (
          <ThreeDayView
            startDate={threeDayStart}
            bookingsByDateKey={threeBookingsByDateKey}
            operatingWindowsByDateKey={threeOperatingWindowsByDateKey}
            dayStartMin={timelineCanvas.dayStartMin}
            dayEndMin={timelineCanvas.dayEndMin}
            todayKey={now.dateKey}
            nowMin={threeNowMin}
            onBookingClick={(booking) =>
              flash(`Booking detail · ${booking.clientName} (soon)`)
            }
            onSlotClick={(dateKey, startMin) => openAddSheet(startMin, dateKey)}
            onBookingMove={handleBookingMove}
            onSwipePrev={navPrev}
            onSwipeNext={navNext}
          />
        ) : (
          <MonthView
            month={viewMonth}
            selected={selectedDate}
            todayKey={now.dateKey}
            metaByDateKey={metaByDateKey}
            dayBookings={dayBookings}
            onSelect={selectDate}
            onBookingClick={(booking) =>
              flash(`Booking detail · ${booking.clientName} (soon)`)
            }
          />
        )}
      </div>

      {!sheetOpen ? (
        <BookingFab onClick={() => openAddSheet(fabDefaultStart)} />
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

      {toast && !sheetOpen ? (
        <div className="sp-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
