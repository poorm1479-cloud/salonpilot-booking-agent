"use client";

import { LayoutGrid, List } from "lucide-react";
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
} from "@/lib/http/public-book";

import "./book.css";

type Step = "service" | "datetime" | "details" | "done";
type ServiceViewMode = "list" | "icons";

type ChatMessage = {
  id: string;
  role: "assistant" | "user";
  text: string;
};

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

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

function parseDateKey(dateKey: string): { y: number; m: number; d: number } {
  const [y, m, d] = dateKey.split("-").map(Number);
  return { y: y!, m: m ?? 1, d: d ?? 1 };
}

function formatDateHeading(dateKey: string): string {
  const { y, m, d } = parseDateKey(dateKey);
  const date = new Date(y, m - 1, d);
  return `${DAY_NAMES[date.getDay()]}, ${MONTH_NAMES[date.getMonth()]} ${d}`;
}

function formatDateChip(dateKey: string) {
  const { y, m, d } = parseDateKey(dateKey);
  const date = new Date(y, m - 1, d);
  return {
    day: DAY_NAMES[date.getDay()]!,
    num: d,
    month: MONTH_NAMES[date.getMonth()]!,
  };
}

function salonInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "?";
  }
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toUpperCase();
  }
  return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
}

function serviceInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    return "?";
  }
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return words[0]!.slice(0, 2).toUpperCase();
  }
  return `${words[0]![0] ?? ""}${words[1]![0] ?? ""}`.toUpperCase();
}

function formatDurationLabel(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = minutes / 60;
  if (Number.isInteger(hours)) {
    return hours === 1 ? "1 hr" : `${hours} hr`;
  }
  return formatDuration(minutes);
}

function stepIndex(step: Step): number {
  switch (step) {
    case "service":
      return 1;
    case "datetime":
      return 2;
    case "details":
      return 3;
    case "done":
      return 4;
  }
}

function buildCalendarUrl(input: {
  title: string;
  date: string;
  time: string;
  durationMinutes: number;
  location: string | null;
  details: string;
}): string {
  const [yh, mh, dh] = input.date.split("-").map(Number);
  const [hour, minute] = input.time.split(":").map(Number);
  const start = new Date(yh!, (mh ?? 1) - 1, dh ?? 1, hour ?? 0, minute ?? 0, 0);
  const end = new Date(start.getTime() + input.durationMinutes * 60_000);

  const stamp = (d: Date) =>
    `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}T${pad2(d.getHours())}${pad2(d.getMinutes())}00`;

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: input.title,
    dates: `${stamp(start)}/${stamp(end)}`,
    details: input.details,
  });
  if (input.location) {
    params.set("location", input.location);
  }
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function BookAiChat({
  page,
  open,
  onClose,
}: {
  page: PublicBookPage;
  open: boolean;
  onClose: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: "welcome",
      role: "assistant",
      text: `Hi! I can help you pick the right service, check pricing, or answer questions about ${page.name}. What are you looking for?`,
    },
  ]);
  const [draft, setDraft] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open && !started) {
      setStarted(true);
    }
  }, [open, started]);

  useEffect(() => {
    if (!started) {
      return;
    }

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
  }, [page.slug, started]);

  useEffect(() => {
    if (open) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, sending, open]);

  async function sendText(text: string) {
    const trimmed = text.trim();
    if (!trimmed || !sessionId || sending) {
      return;
    }

    const userMessage: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMessage]);
    setDraft("");
    setSending(true);
    setError(null);

    try {
      const result = await sendPublicChatTurn(page.slug, sessionId, trimmed);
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

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    await sendText(draft);
  }

  const sendDisabled = !ready || sending || !sessionId || !draft.trim();
  const quickDisabled = !ready || sending || !sessionId;

  const quickChips = [
    "What service is right for me?",
    "How much do services cost?",
    "What is your cancellation policy?",
    "Where are you located?",
  ];

  return (
    <div
      className={open ? "bk-ai-overlay bk-ai-overlay-open" : "bk-ai-overlay"}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      role="presentation"
    >
      <div
        className="bk-ai-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Ask ${page.name}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bk-ai-header">
          <div className="bk-ai-avatar" aria-hidden="true">
            ✨
          </div>
          <div>
            <div className="bk-ai-header-title">Ask {page.name}</div>
            <div className="bk-ai-header-sub">● Usually replies instantly</div>
          </div>
          <button
            type="button"
            className="bk-ai-close"
            onClick={onClose}
            aria-label="Close chat"
          >
            ✕
          </button>
        </div>

        <div className="bk-ai-messages" role="log" aria-live="polite">
          {messages.map((message) => (
            <div
              key={message.id}
              className={
                message.role === "user"
                  ? "bk-ai-msg bk-ai-msg-user"
                  : "bk-ai-msg bk-ai-msg-bot"
              }
            >
              <div className="bk-ai-msg-avatar" aria-hidden="true">
                {message.role === "user" ? "👤" : "✨"}
              </div>
              <div className="bk-ai-msg-bubble">{message.text}</div>
            </div>
          ))}
          {sending ? (
            <div className="bk-ai-msg bk-ai-msg-bot">
              <div className="bk-ai-msg-avatar" aria-hidden="true">
                ✨
              </div>
              <div className="bk-ai-typing" aria-label="Thinking">
                <span />
                <span />
                <span />
              </div>
            </div>
          ) : null}
          {error ? <p className="bk-error">{error}</p> : null}
          <div ref={bottomRef} />
        </div>

        <div className="bk-ai-chips">
          {quickChips.map((chip) => (
            <button
              key={chip}
              type="button"
              className="bk-ai-chip"
              disabled={quickDisabled}
              onClick={() => {
                void sendText(chip);
              }}
            >
              {chip}
            </button>
          ))}
        </div>

        <form className="bk-ai-input-row" onSubmit={(e) => void handleSubmit(e)}>
          <input
            className="bk-ai-input"
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={ready ? "Ask anything…" : "Starting chat…"}
            aria-label="Message"
            autoComplete="off"
            disabled={!ready || !sessionId}
          />
          <button
            type="submit"
            className="bk-ai-send"
            disabled={sendDisabled}
            aria-label="Send"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M22 2L11 13" />
              <path d="M22 2l-7 20-4-9-9-4 20-7z" />
            </svg>
          </button>
        </form>
      </div>
    </div>
  );
}

export function BookFlow({ page }: { page: PublicBookPage }) {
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
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmation, setConfirmation] =
    useState<PublicCreateBookingResult | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiHintHidden, setAiHintHidden] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [openCategories, setOpenCategories] = useState<Set<string>>(() => {
    const first = page.services[0]?.category?.trim() || "General";
    return new Set([first]);
  });
  const [serviceViewMode, setServiceViewMode] = useState<ServiceViewMode>("list");

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("bk-page");
    return () => {
      root.classList.remove("bk-page");
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setAiHintHidden(true), 6000);
    return () => window.clearTimeout(timer);
  }, []);

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  function handleAiFabClick() {
    if (!page.ai_assistant_enabled) {
      showToast("This feature is not available on this booking page.");
      setAiHintHidden(true);
      return;
    }
    setAiOpen(true);
    setAiHintHidden(true);
  }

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

  const current = stepIndex(step);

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
    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    if (!trimmedName || trimmedPhone.length < 7) {
      setSubmitError("Please enter your name and phone number.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await createPublicBooking(page.slug, {
        service_id: service.id,
        date: selectedSlot.date,
        time: selectedSlot.time,
        customer_name: trimmedName,
        customer_phone: trimmedPhone,
        staff_id: selectedSlot.staff_id,
        customer_email: email.trim() || null,
        notes: notes.trim() || null,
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

  function resetBooking() {
    setService(null);
    setSelectedSlot(null);
    setSelectedDate(dateKeyInTimeZone(page.timezone));
    setSlots([]);
    setName("");
    setPhone("");
    setEmail("");
    setNotes("");
    setSubmitError(null);
    setConfirmation(null);
    setStep("service");
  }

  function goNext() {
    if (step === "service" && service) {
      setStep("datetime");
      return;
    }
    if (step === "datetime" && selectedSlot) {
      setStep("details");
      return;
    }
    if (step === "details") {
      void handleConfirm();
    }
  }

  function goBack() {
    if (step === "datetime") {
      setSelectedSlot(null);
      setStep("service");
      return;
    }
    if (step === "details") {
      setStep("datetime");
    }
  }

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

  const nextDisabled =
    submitting ||
    (step === "service" && !service) ||
    (step === "datetime" && (!selectedSlot || !selectedSlot.available)) ||
    (step === "details" &&
      (name.trim().length < 1 || phone.trim().length < 7));

  const nextLabel =
    step === "details"
      ? submitting
        ? "Booking…"
        : "Confirm Booking"
      : "Continue";

  const priceLabel = service ? formatServicePrice(service) : null;

  return (
    <div className="bk-frame">
      <div className="bk-shell">
            <div className="bk-top">
          <header className="bk-header">
            <div className="bk-avatar" aria-hidden="true">
              {salonInitials(page.name)}
            </div>
            <div className="bk-header-text">
              <h1 className="bk-salon">{page.name}</h1>
              {location ? (
                <div className="bk-meta">
                  <span>📍 {location}</span>
                </div>
              ) : null}
            </div>
          </header>

          {step !== "done" ? (
            <div className="bk-steps">
              <div className="bk-steps-bar" aria-hidden="true">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className={
                      i < current
                        ? "bk-step-dot bk-step-dot-done"
                        : i === current
                          ? "bk-step-dot bk-step-dot-active"
                          : "bk-step-dot"
                    }
                  />
                ))}
              </div>
            </div>
          ) : null}
            </div>

            <div className="bk-scroll">
        {step === "service" ? (
          <section className="bk-panel" aria-labelledby="bk-services-title">
            <div className="bk-services-toolbar">
              <h2 id="bk-services-title" className="bk-services-heading">
                Choose a service
              </h2>
              <div
                className="bk-view-toggle"
                role="group"
                aria-label="Service view"
              >
                <button
                  type="button"
                  className={
                    serviceViewMode === "list"
                      ? "bk-view-toggle-btn bk-view-toggle-btn-active"
                      : "bk-view-toggle-btn"
                  }
                  aria-label="List view"
                  aria-pressed={serviceViewMode === "list"}
                  onClick={() => setServiceViewMode("list")}
                >
                  <List size={16} strokeWidth={2} aria-hidden />
                </button>
                <button
                  type="button"
                  className={
                    serviceViewMode === "icons"
                      ? "bk-view-toggle-btn bk-view-toggle-btn-active"
                      : "bk-view-toggle-btn"
                  }
                  aria-label="Icon view"
                  aria-pressed={serviceViewMode === "icons"}
                  onClick={() => setServiceViewMode("icons")}
                >
                  <LayoutGrid size={16} strokeWidth={2} aria-hidden />
                </button>
              </div>
            </div>
            <div className="bk-category-list">
              {serviceGroups.map((group) => {
                const open = openCategories.has(group.category);
                const panelId = `bk-cat-${group.category.replace(/\s+/g, "-").toLowerCase()}`;
                const selectedInGroup = group.services.some(
                  (item) => item.id === service?.id,
                );
                const selectedName = selectedInGroup ? service?.name : null;
                return (
                  <div
                    key={group.category}
                    className={
                      open
                        ? "bk-category-block bk-category-block-open"
                        : "bk-category-block"
                    }
                  >
                    <button
                      type="button"
                      className="bk-category-toggle"
                      aria-expanded={open}
                      aria-controls={panelId}
                      onClick={() => toggleCategory(group.category)}
                    >
                      <span className="bk-category-toggle-main">
                        <span className="bk-category-title">{group.category}</span>
                        <span className="bk-category-hint">
                          {selectedName
                            ? `Selected: ${selectedName}`
                            : `${group.services.length} service${group.services.length === 1 ? "" : "s"}`}
                        </span>
                      </span>
                      <span className="bk-category-meta">
                        <span className="bk-category-count">
                          {group.services.length}
                        </span>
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
                      <ul
                        id={panelId}
                        className={
                          serviceViewMode === "icons"
                            ? "bk-service-grid"
                            : "bk-service-list"
                        }
                      >
                        {group.services.map((item) => {
                          const price = formatServicePrice(item);
                          const selected = service?.id === item.id;
                          if (serviceViewMode === "icons") {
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
                                  <span className="bk-service-card-media" aria-hidden="true">
                                    {item.image_url ? (
                                      /* eslint-disable-next-line @next/next/no-img-element */
                                      <img src={item.image_url} alt="" />
                                    ) : (
                                      <span className="bk-service-card-fallback">
                                        {serviceInitials(item.name)}
                                      </span>
                                    )}
                                    {selected ? (
                                      <span className="bk-service-card-check">
                                        <svg viewBox="0 0 24 24">
                                          <path d="M20 6L9 17l-5-5" />
                                        </svg>
                                      </span>
                                    ) : null}
                                  </span>
                                  <span className="bk-service-card-body">
                                    <span className="bk-service-name">{item.name}</span>
                                    <span className="bk-service-card-meta">
                                      <span className="bk-service-duration">
                                        {formatDurationLabel(item.duration_minutes)}
                                      </span>
                                      {price ? (
                                        <span className="bk-service-price">{price}</span>
                                      ) : null}
                                    </span>
                                  </span>
                                </button>
                              </li>
                            );
                          }
                          return (
                            <li key={item.id}>
                              <button
                                type="button"
                                className={
                                  selected
                                    ? "bk-service-item bk-service-item-selected"
                                    : "bk-service-item"
                                }
                                aria-pressed={selected}
                                onClick={() => setService(item)}
                              >
                                {item.image_url ? (
                                  <span
                                    className={
                                      selected
                                        ? "bk-service-thumb bk-service-thumb-selected"
                                        : "bk-service-thumb"
                                    }
                                    aria-hidden="true"
                                  >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={item.image_url} alt="" />
                                    {selected ? (
                                      <span className="bk-service-thumb-check">
                                        <svg viewBox="0 0 24 24">
                                          <path d="M20 6L9 17l-5-5" />
                                        </svg>
                                      </span>
                                    ) : null}
                                  </span>
                                ) : (
                                  <span className="bk-service-check" aria-hidden="true">
                                    <svg viewBox="0 0 24 24">
                                      <path d="M20 6L9 17l-5-5" />
                                    </svg>
                                  </span>
                                )}
                                <span className="bk-service-info">
                                  <span className="bk-service-name">{item.name}</span>
                                  <span className="bk-service-duration">
                                    {formatDurationLabel(item.duration_minutes)}
                                  </span>
                                </span>
                                {price ? (
                                  <span className="bk-service-price">{price}</span>
                                ) : null}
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
          </section>
        ) : null}

        {step === "datetime" && service ? (
          <section className="bk-panel" aria-labelledby="bk-when-title">
            <h2 id="bk-when-title" className="visually-hidden">
              Pick a date and time
            </h2>
            <p className="bk-section-label">Select Date</p>
            <div className="bk-date-strip" role="listbox" aria-label="Dates">
              {dayOptions.map((key) => {
                const chip = formatDateChip(key);
                const selected = key === selectedDate;
                return (
                  <button
                    key={key}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={
                      selected
                        ? "bk-date-chip bk-date-chip-selected"
                        : "bk-date-chip"
                    }
                    onClick={() => setSelectedDate(key)}
                  >
                    <span className="bk-dc-day">{chip.day}</span>
                    <span className="bk-dc-num">{chip.num}</span>
                    <span className="bk-dc-month">{chip.month}</span>
                  </button>
                );
              })}
            </div>

            <p className="bk-section-label">Select Time</p>
            {slotsLoading ? (
              <p className="bk-muted">Loading times…</p>
            ) : slotsError ? (
              <p className="bk-error">{slotsError}</p>
            ) : slots.length === 0 ? (
              <p className="bk-muted">Closed this day. Try another date.</p>
            ) : (
              <div className="bk-time-grid">
                {slots.map((slot) => {
                  const active =
                    selectedSlot?.time === slot.time &&
                    selectedSlot.date === slot.date;
                  const unavailable = !slot.available;
                  return (
                    <button
                      key={`${slot.date}-${slot.time}-${slot.staff_id}`}
                      type="button"
                      className={
                        active
                          ? "bk-time-slot bk-time-slot-selected"
                          : unavailable
                            ? "bk-time-slot bk-time-slot-unavailable"
                            : "bk-time-slot"
                      }
                      disabled={unavailable}
                      aria-disabled={unavailable}
                      aria-pressed={active}
                      onClick={() => {
                        if (!unavailable) {
                          setSelectedSlot(slot);
                        }
                      }}
                    >
                      {formatSlotLabel(slot.time)}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}

        {step === "details" && service && selectedSlot ? (
          <section className="bk-panel" aria-labelledby="bk-details-title">
            <h2 id="bk-details-title" className="visually-hidden">
              Your details
            </h2>
            <div className="bk-summary-card">
              <div className="bk-summary-row">
                <span className="bk-summary-label">Service</span>
                <span className="bk-summary-value">{service.name}</span>
              </div>
              <div className="bk-summary-row">
                <span className="bk-summary-label">Date</span>
                <span className="bk-summary-value">
                  {formatDateHeading(selectedSlot.date)}
                </span>
              </div>
              <div className="bk-summary-row">
                <span className="bk-summary-label">Time</span>
                <span className="bk-summary-value">
                  {formatSlotLabel(selectedSlot.time)}
                </span>
              </div>
              {priceLabel ? (
                <div className="bk-summary-row">
                  <span className="bk-summary-label">Price</span>
                  <span className="bk-summary-value bk-summary-total">
                    {priceLabel}
                  </span>
                </div>
              ) : null}
            </div>

            <div className="bk-form-group">
              <label className="bk-form-label" htmlFor="bk-name">
                Full Name
              </label>
              <input
                id="bk-name"
                className="bk-form-input"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
              />
            </div>
            <div className="bk-form-group">
              <label className="bk-form-label" htmlFor="bk-phone">
                Phone Number
              </label>
              <input
                id="bk-phone"
                className="bk-form-input"
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(555) 000-0000"
              />
            </div>
            <div className="bk-form-group">
              <label className="bk-form-label" htmlFor="bk-email">
                Email
              </label>
              <input
                id="bk-email"
                className="bk-form-input"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@example.com"
              />
            </div>
            <div className="bk-form-group">
              <label className="bk-form-label" htmlFor="bk-notes">
                Notes (optional)
              </label>
              <textarea
                id="bk-notes"
                className="bk-form-textarea"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Reference photos, allergies, special requests…"
              />
            </div>

            {submitError ? <p className="bk-error">{submitError}</p> : null}
          </section>
        ) : null}

        {step === "done" && confirmation ? (
          <section className="bk-panel" aria-live="polite">
            <div className="bk-confirm-wrap">
              {confirmation.status === "held" ? (
                <>
                  <div className="bk-confirm-icon is-pending" aria-hidden="true">
                    <svg viewBox="0 0 24 24">
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 7v5l3 2" />
                    </svg>
                  </div>
                  <h2 className="bk-confirm-title">Booking pending</h2>
                  <p className="bk-confirm-sub">
                    Your booking is being confirmed. We&apos;ll notify you once
                    it&apos;s approved.
                  </p>
                </>
              ) : (
                <>
                  <div className="bk-confirm-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24">
                      <path d="M20 6L9 17l-5-5" />
                    </svg>
                  </div>
                  <h2 className="bk-confirm-title">You&apos;re booked!</h2>
                  <p className="bk-confirm-sub">
                    You&apos;re all set, {confirmation.customer_name}. See you
                    soon!
                  </p>
                </>
              )}
            </div>

            <div className="bk-confirm-card">
              <div className="bk-confirm-detail-row">
                <span className="bk-cd-icon" aria-hidden="true">
                  ✂️
                </span>
                <div className="bk-cd-text">
                  <div className="bk-cd-main">{confirmation.service_name}</div>
                  <div className="bk-cd-sub">
                    {service
                      ? formatDurationLabel(service.duration_minutes)
                      : null}
                    {service && priceLabel ? ` · ${priceLabel}` : null}
                  </div>
                </div>
              </div>
              <div className="bk-confirm-detail-row">
                <span className="bk-cd-icon" aria-hidden="true">
                  📅
                </span>
                <div className="bk-cd-text">
                  <div className="bk-cd-main">
                    {formatDateHeading(confirmation.date)}
                  </div>
                  <div className="bk-cd-sub">
                    {formatSlotLabel(confirmation.time)}
                    {confirmation.staff_name
                      ? ` · ${confirmation.staff_name}`
                      : null}
                  </div>
                </div>
              </div>
              {page.address || location ? (
                <div className="bk-confirm-detail-row">
                  <span className="bk-cd-icon" aria-hidden="true">
                    📍
                  </span>
                  <div className="bk-cd-text">
                    <div className="bk-cd-main">{page.name}</div>
                    <div className="bk-cd-sub">
                      {page.address?.trim() || location}
                    </div>
                  </div>
                </div>
              ) : null}
              <div className="bk-confirm-detail-row">
                <span className="bk-cd-icon" aria-hidden="true">
                  👤
                </span>
                <div className="bk-cd-text">
                  <div className="bk-cd-main">{confirmation.customer_name}</div>
                  <div className="bk-cd-sub">{phone.trim()}</div>
                </div>
              </div>
            </div>

            <div className="bk-confirm-actions">
              {confirmation.status !== "held" ? (
                <a
                  className="bk-btn bk-btn-primary"
                  href={buildCalendarUrl({
                    title: `${confirmation.service_name} at ${page.name}`,
                    date: confirmation.date,
                    time: confirmation.time,
                    durationMinutes: service?.duration_minutes ?? 60,
                    location: page.address,
                    details: `Booking with ${page.name}`,
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  📅 Add to Calendar
                </a>
              ) : null}
              <button
                type="button"
                className={
                  confirmation.status === "held"
                    ? "bk-btn bk-btn-primary"
                    : "bk-btn bk-btn-outline"
                }
                onClick={resetBooking}
              >
                Book Another Appointment
              </button>
            </div>
          </section>
        ) : null}

            <p className="bk-powered">
              Powered by <b>SalonPilot</b>
            </p>
            </div>

            {step !== "done" ? (
              <div className="bk-nav">
            {step !== "service" ? (
              <button
                type="button"
                className="bk-btn bk-btn-outline bk-btn-back"
                onClick={goBack}
              >
                Back
              </button>
            ) : null}
            <button
              type="button"
              className="bk-btn bk-btn-primary bk-btn-next"
              disabled={nextDisabled}
              onClick={goNext}
            >
              {nextLabel}
            </button>
              </div>
            ) : null}

            {step !== "done" ? (
              <>
                {page.ai_assistant_enabled ? (
                  <div
                    className={
                      aiHintHidden || aiOpen
                        ? "bk-ai-hint bk-ai-hint-hidden"
                        : "bk-ai-hint"
                    }
                  >
                    Need help choosing? Ask me anything 👋
                  </div>
                ) : null}
                <button
                  type="button"
                  className="bk-ai-fab"
                  onClick={handleAiFabClick}
                  aria-label="Open booking assistant"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 3l1.9 4.9L19 9.8l-4.9 1.9L12 17l-1.9-5.3-4.9-1.9 4.9-1.9L12 3z" />
                    <path d="M19 3l.7 1.8L21.5 5.5l-1.8.7L19 8l-.7-1.8-1.8-.7 1.8-.7L19 3z" />
                  </svg>
                </button>
              </>
            ) : null}
      </div>

      <BookAiChat
        page={page}
        open={aiOpen}
        onClose={() => setAiOpen(false)}
      />

      {toast ? (
        <div className="bk-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
