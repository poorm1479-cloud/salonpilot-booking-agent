"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import {
  createPublicBooking,
  createPublicChatSession,
  fetchPublicSlots,
  formatBookLocation,
  formatDuration,
  formatServicePrice,
  formatSlotLabel,
  PublicBookApiError,
  sendPublicChatTurn,
  type PublicBookPage,
  type PublicCreateBookingResult,
  type PublicService,
  type PublicSlot,
} from "@/lib/public-book-api";

import "./book.css";

type Step = "service" | "datetime" | "details" | "done";
type Tab = "browse" | "chat";

type ChatMessage = {
  id: string;
  role: "assistant" | "user";
  text: string;
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function dateKeyInTimeZone(timeZone: string, date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  return `${year}-${month}-${day}`;
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(y!, (m ?? 1) - 1, (d ?? 1) + days));
  return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`;
}

function formatDateHeading(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const date = new Date(y!, (m ?? 1) - 1, d ?? 1);
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function salonInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed[0]!.toUpperCase() : "?";
}

function BookChat({ page }: { page: PublicBookPage }) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: "welcome",
      role: "assistant",
      text: `Hi! I’m the ${page.name} booking assistant. Tell me what you’d like to book.`,
    },
  ]);
  const [draft, setDraft] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setReady(false);
    setError(null);
    setSessionId(null);

    void createPublicChatSession(page.slug, controller.signal)
      .then((created) => {
        if (cancelled) {
          return;
        }
        setSessionId(created.session_id);
        setReady(true);
      })
      .catch((err: unknown) => {
        if (
          cancelled ||
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        setError(
          err instanceof PublicBookApiError
            ? err.message
            : "Could not start chat",
        );
        setReady(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [page.slug]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !sessionId || sending) {
      return;
    }

    const userMessage: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text,
    };
    setMessages((prev) => [...prev, userMessage]);
    setDraft("");
    setSending(true);
    setError(null);

    try {
      const result = await sendPublicChatTurn(page.slug, sessionId, text);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: result.assistant_text,
        },
      ]);
    } catch (err) {
      setError(
        err instanceof PublicBookApiError
          ? err.message
          : "Could not send message",
      );
    } finally {
      setSending(false);
    }
  }

  const sendDisabled = !ready || sending || !sessionId || !draft.trim();

  return (
    <section className="bk-chat" aria-label="Chat booking">
      <div className="bk-chat-thread" role="log" aria-live="polite">
        {messages.map((message) => (
          <div
            key={message.id}
            className={
              message.role === "user"
                ? "bk-chat-bubble bk-chat-bubble-user"
                : "bk-chat-bubble bk-chat-bubble-assistant"
            }
          >
            {message.text.split("\n").map((line, index) => (
              <span key={`${message.id}-${index}`}>
                {index > 0 ? <br /> : null}
                {line}
              </span>
            ))}
          </div>
        ))}
        {sending ? (
          <div className="bk-chat-bubble bk-chat-bubble-assistant bk-chat-typing">
            Thinking…
          </div>
        ) : null}
        {error ? <p className="bk-error">{error}</p> : null}
        <div ref={bottomRef} />
      </div>
      <div className="bk-footer">
        <form className="bk-chat-composer" onSubmit={(e) => void handleSubmit(e)}>
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              ready ? "Message the booking assistant…" : "Starting chat…"
            }
            aria-label="Message"
            autoComplete="off"
            disabled={!ready || !sessionId}
          />
          <button
            type="submit"
            className="bk-chat-send"
            disabled={sendDisabled}
          >
            {sending ? "…" : "Send"}
          </button>
        </form>
      </div>
    </section>
  );
}

export function BookFlow({ page }: { page: PublicBookPage }) {
  const [tab, setTab] = useState<Tab>("browse");
  const [step, setStep] = useState<Step>("service");
  const [service, setService] = useState<PublicService | null>(null);
  const [selectedDate, setSelectedDate] = useState(() =>
    dateKeyInTimeZone(page.timezone),
  );
  const [slots, setSlots] = useState<PublicSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<PublicSlot | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmation, setConfirmation] =
    useState<PublicCreateBookingResult | null>(null);
  const [openCategories, setOpenCategories] = useState<Set<string>>(
    () => new Set(),
  );
  const [chatVisited, setChatVisited] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("bk-page");
    return () => {
      root.classList.remove("bk-page");
    };
  }, []);

  useEffect(() => {
    if (tab === "chat") {
      setChatVisited(true);
    }
  }, [tab]);

  const location = formatBookLocation(page.address);
  const dayOptions = useMemo(() => {
    const today = dateKeyInTimeZone(page.timezone);
    return Array.from({ length: 14 }, (_, i) => addDaysToDateKey(today, i));
  }, [page.timezone]);

  const serviceGroups = useMemo(() => {
    const order: string[] = [];
    const byCategory = new Map<string, PublicService[]>();
    for (const item of page.services) {
      const category = item.category?.trim() || "General";
      if (!byCategory.has(category)) {
        byCategory.set(category, []);
        order.push(category);
      }
      byCategory.get(category)!.push(item);
    }
    return order.map((category) => ({
      category,
      services: byCategory.get(category)!,
    }));
  }, [page.services]);

  useEffect(() => {
    if (step !== "datetime" || !service) {
      return;
    }

    const controller = new AbortController();
    setSlotsLoading(true);
    setSlotsError(null);
    setSelectedSlot(null);

    void fetchPublicSlots(page.slug, service.id, selectedDate, controller.signal)
      .then((next) => {
        setSlots(next);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        const message =
          err instanceof PublicBookApiError
            ? err.message
            : "Could not load available times";
        setSlots([]);
        setSlotsError(message);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setSlotsLoading(false);
        }
      });

    return () => controller.abort();
  }, [step, service, selectedDate, page.slug]);

  async function handleConfirm() {
    if (!service || !selectedSlot) {
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await createPublicBooking(page.slug, {
        service_id: service.id,
        date: selectedSlot.date,
        time: selectedSlot.time,
        customer_name: name,
        customer_phone: phone,
        staff_id: selectedSlot.staff_id,
      });
      setConfirmation(result);
      setStep("done");
    } catch (err) {
      setSubmitError(
        err instanceof PublicBookApiError
          ? err.message
          : "Could not complete booking",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const showBrowseChrome = tab === "browse" && step !== "done";

  function toggleCategory(category: string) {
    setOpenCategories((prev) => {
      const next = new Set(prev);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });
  }

  if (step === "done" && confirmation) {
    return (
      <div className="bk-frame">
        <div className="bk-shell">
          <div className="bk-top">
            <header className="bk-header">
              <div className="bk-avatar" aria-hidden="true">
                {salonInitial(page.name)}
              </div>
              <h1 className="bk-salon">{page.name}</h1>
              {location ? <p className="bk-location">{location}</p> : null}
            </header>
          </div>
          <div className="bk-body">
            <section className="bk-confirm" aria-live="polite">
              <p className="bk-confirm-lead">
                You&apos;re booked, {confirmation.customer_name}.
              </p>
              <dl className="bk-summary">
                <div>
                  <dt>Service</dt>
                  <dd>{confirmation.service_name}</dd>
                </div>
                <div>
                  <dt>When</dt>
                  <dd>
                    {formatDateHeading(confirmation.date)} ·{" "}
                    {formatSlotLabel(confirmation.time)}
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bk-frame">
    <div className="bk-shell">
      <div className="bk-top">
        <header className="bk-header">
          <div className="bk-avatar" aria-hidden="true">
            {salonInitial(page.name)}
          </div>
          <h1 className="bk-salon">{page.name}</h1>
          {location ? <p className="bk-location">{location}</p> : null}
        </header>
      </div>

      <div className="bk-tabs-bar">
        <div className="bk-tabs" role="tablist" aria-label="Booking mode">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "browse"}
            className={tab === "browse" ? "bk-tab bk-tab-active" : "bk-tab"}
            onClick={() => setTab("browse")}
          >
            Browse
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "chat"}
            className={tab === "chat" ? "bk-tab bk-tab-active" : "bk-tab"}
            onClick={() => setTab("chat")}
          >
            Chat
          </button>
        </div>
      </div>

      <div className="bk-body">
      {chatVisited ? (
        <div
          className={tab === "chat" ? "bk-chat-panel" : "bk-chat-panel bk-chat-panel-hidden"}
          aria-hidden={tab !== "chat"}
        >
          <BookChat page={page} />
        </div>
      ) : null}

      {showBrowseChrome && step === "service" ? (
        <section className="bk-section" aria-labelledby="bk-services-title">
          <h2 id="bk-services-title" className="bk-section-title">
            Select a service
          </h2>
          <div className="bk-category-list">
            {serviceGroups.map((group) => {
              const open = openCategories.has(group.category);
              const panelId = `bk-cat-${group.category.replace(/\s+/g, "-").toLowerCase()}`;
              return (
                <div key={group.category} className="bk-category">
                  <button
                    type="button"
                    className="bk-category-toggle"
                    aria-expanded={open}
                    aria-controls={panelId}
                    onClick={() => toggleCategory(group.category)}
                  >
                    <span className="bk-category-label">{group.category}</span>
                    <span className="bk-category-meta">
                      {group.services.length}
                      <span
                        className={
                          open
                            ? "bk-category-chevron bk-category-chevron-open"
                            : "bk-category-chevron"
                        }
                        aria-hidden="true"
                      >
                        <svg viewBox="0 0 16 16" width="14" height="14" fill="none">
                          <path
                            d="M4 6.5 8 10.5 12 6.5"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </span>
                    </span>
                  </button>
                  {open ? (
                    <ul id={panelId} className="bk-service-list">
                      {group.services.map((item) => {
                        const price = formatServicePrice(item);
                        const selected = service?.id === item.id;
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              className={
                                selected
                                  ? "bk-service-card bk-service-card-selected"
                                  : "bk-service-card"
                              }
                              aria-pressed={selected}
                              onClick={() => setService(item)}
                            >
                              <span className="bk-service-main">
                                <span className="bk-service-name">{item.name}</span>
                                <span className="bk-service-duration">
                                  {formatDuration(item.duration_minutes)}
                                </span>
                              </span>
                              <span className="bk-service-aside">
                                {price ? (
                                  <span className="bk-service-price">{price}</span>
                                ) : null}
                                {selected ? (
                                  <span className="bk-check" aria-hidden="true">
                                    <svg
                                      viewBox="0 0 16 16"
                                      width="12"
                                      height="12"
                                      fill="none"
                                    >
                                      <path
                                        d="M3.5 8.2 6.4 11l6.1-6.5"
                                        stroke="currentColor"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                      />
                                    </svg>
                                  </span>
                                ) : null}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="bk-footer">
            <button
              type="button"
              className="bk-primary"
              disabled={!service}
              onClick={() => {
                if (service) {
                  setStep("datetime");
                }
              }}
            >
              Next — pick a time
            </button>
          </div>
        </section>
      ) : null}

      {showBrowseChrome && step === "datetime" && service ? (
        <section className="bk-section" aria-labelledby="bk-when-title">
          <button
            type="button"
            className="bk-back"
            onClick={() => {
              setStep("service");
              setSelectedSlot(null);
            }}
          >
            ← Services
          </button>
          <h2 id="bk-when-title" className="bk-section-title">
            {service.name}
          </h2>
          <p className="bk-section-sub">Pick a day and time</p>

          <div className="bk-day-scroller" role="listbox" aria-label="Dates">
            {dayOptions.map((key) => (
              <button
                key={key}
                type="button"
                role="option"
                aria-selected={key === selectedDate}
                className={
                  key === selectedDate ? "bk-day bk-day-active" : "bk-day"
                }
                onClick={() => setSelectedDate(key)}
              >
                {formatDateHeading(key)}
              </button>
            ))}
          </div>

          {slotsLoading ? (
            <p className="bk-muted">Loading times…</p>
          ) : slotsError ? (
            <p className="bk-error">{slotsError}</p>
          ) : slots.length === 0 ? (
            <p className="bk-muted">No openings this day. Try another date.</p>
          ) : (
            <div className="bk-slot-grid">
              {slots.map((slot) => {
                const active =
                  selectedSlot?.time === slot.time &&
                  selectedSlot.date === slot.date;
                return (
                  <button
                    key={`${slot.date}-${slot.time}`}
                    type="button"
                    className={active ? "bk-slot bk-slot-active" : "bk-slot"}
                    onClick={() => setSelectedSlot(slot)}
                  >
                    {formatSlotLabel(slot.time)}
                  </button>
                );
              })}
            </div>
          )}

          <div className="bk-footer">
            <button
              type="button"
              className="bk-primary"
              disabled={!selectedSlot}
              onClick={() => setStep("details")}
            >
              Next — your details
            </button>
          </div>
        </section>
      ) : null}

      {showBrowseChrome && step === "details" && service && selectedSlot ? (
        <section className="bk-section" aria-labelledby="bk-details-title">
          <button
            type="button"
            className="bk-back"
            onClick={() => setStep("datetime")}
          >
            ← Times
          </button>
          <h2 id="bk-details-title" className="bk-section-title">
            Your details
          </h2>
          <p className="bk-section-sub">
            {service.name} · {formatDateHeading(selectedSlot.date)} ·{" "}
            {formatSlotLabel(selectedSlot.time)}
          </p>

          <label className="bk-field">
            <span>Name</span>
            <input
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
            />
          </label>
          <label className="bk-field">
            <span>Phone</span>
            <input
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="(555) 123-4567"
            />
          </label>

          {submitError ? <p className="bk-error">{submitError}</p> : null}

          <div className="bk-footer">
            <button
              type="button"
              className="bk-primary"
              disabled={
                submitting || name.trim().length < 1 || phone.trim().length < 7
              }
              onClick={() => {
                void handleConfirm();
              }}
            >
              {submitting ? "Booking…" : "Confirm booking"}
            </button>
          </div>
        </section>
      ) : null}
      </div>
    </div>
    </div>
  );
}

