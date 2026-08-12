"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent,
  type TransitionEvent,
} from "react";

import type { CalendarBooking, DayWindow } from "@/lib/supabase/bookings";
import {
  closedBandsForDay,
  dateKeyFromLocalDate,
  formatClock,
  formatTimeRange24,
  hourLabel,
  isWithinOperatingHours,
} from "@/lib/supabase/bookings";

/** ~56px per hour — compact 3-day timeline density. */
export const THREE_PX_PER_MIN = 56 / 60;
/** ~80px per hour — day timeline density. */
export const DAY_PX_PER_MIN = 80 / 60;
const MIN_BLOCK_PX_THREE = 18;
const MIN_BLOCK_PX_DAY = 28;
const SLIDE_MS = 280;
const SWIPE_LOCK_PX = 10;
const SWIPE_THRESHOLD_RATIO = 0.2;
const SWIPE_THRESHOLD_MIN = 36;
const LONG_PRESS_MS = 350;
/** Empty-slot create — longer than booking drag to avoid accidents. */
const SLOT_LONG_PRESS_MS = 600;
/** Finger jitter while holding — don't cancel too eagerly. */
const LONG_PRESS_MOVE_PX = 16;
const SLOT_LONG_PRESS_MOVE_PX = 12;
/** Stay in this outer band to auto-advance days while dragging. */
const EDGE_ZONE_PX = 48;
const EDGE_HOLD_MS = 520;
const EDGE_REPEAT_MS = 400;
const TIMELINE_ZOOM_MIN = 0.55;
const TIMELINE_ZOOM_MAX = 2;
const TIMELINE_ZOOM_STEP = 0.1;
const TIMELINE_ZOOM_STORAGE_KEY = "salonpilot-timeline-zoom";

function clampZoom(value: number) {
  return Math.min(TIMELINE_ZOOM_MAX, Math.max(TIMELINE_ZOOM_MIN, value));
}

function readStoredZoom(variant: TimelineViewVariant): number {
  if (typeof window === "undefined") {
    return 1;
  }
  try {
    const raw = sessionStorage.getItem(
      `${TIMELINE_ZOOM_STORAGE_KEY}-${variant}`,
    );
    const parsed = raw ? Number.parseFloat(raw) : 1;
    return Number.isFinite(parsed) ? clampZoom(parsed) : 1;
  } catch {
    return 1;
  }
}

function touchDistance(
  first: { clientX: number; clientY: number },
  second: { clientX: number; clientY: number },
) {
  return Math.hypot(
    first.clientX - second.clientX,
    first.clientY - second.clientY,
  );
}

export type TimelineViewVariant = "day" | "3day";

type ThreeDayViewProps = {
  /** `day` = one visible column + swipe; `3day` = three columns. */
  variant?: TimelineViewVariant;
  startDate: Date;
  bookingsByDateKey: Record<string, CalendarBooking[]>;
  operatingWindowsByDateKey: Record<string, DayWindow>;
  dayStartMin: number;
  dayEndMin: number;
  todayKey: string;
  nowMin?: number | null;
  onBookingClick?: (booking: CalendarBooking) => void;
  onSlotClick?: (dateKey: string, startMin: number) => void;
  onBookingMove?: (
    booking: CalendarBooking,
    next: { dateKey: string; startMin: number },
  ) => void;
  onSwipePrev?: () => void;
  onSwipeNext?: () => void;
};

type DayColumn = {
  date: Date;
  dateKey: string;
  isToday: boolean;
  bookings: CalendarBooking[];
  operatingWindow: DayWindow;
};

type PendingSlide = {
  dir: -1 | 1;
  notifyParent: boolean;
};

type ActiveDrag = {
  booking: CalendarBooking;
  originDateKey: string;
  durationMin: number;
  grabOffsetY: number;
  width: number;
  height: number;
  clientX: number;
  clientY: number;
  previewDateKey: string;
  previewStartMin: number;
};

type PressState = {
  booking: CalendarBooking;
  originDateKey: string;
  pointerId: number;
  startX: number;
  startY: number;
  grabOffsetY: number;
  width: number;
  height: number;
  target: HTMLElement;
};

function startOfLocalDay(date: Date) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function addDaysLocal(date: Date, days: number) {
  const next = startOfLocalDay(date);
  next.setDate(next.getDate() + days);
  return next;
}

const INITIAL_SCROLL_BUFFER_MIN = 30;
const INITIAL_SCROLL_PADDING_PX = 8;

function visibleCenterDateKeys(
  startDate: Date,
  variant: TimelineViewVariant,
): string[] {
  const count = variant === "day" ? 1 : 3;
  const keys: string[] = [];
  for (let offset = 0; offset < count; offset += 1) {
    keys.push(dateKeyFromLocalDate(addDaysLocal(startDate, offset)));
  }
  return keys;
}

function resolveInitialScrollMin(
  visibleDateKeys: string[],
  operatingWindowsByDateKey: Record<string, DayWindow>,
  todayKey: string,
  nowMin: number | null,
  canvasStartMin: number,
): number {
  if (visibleDateKeys.includes(todayKey) && nowMin !== null) {
    const todayWindow = operatingWindowsByDateKey[todayKey];
    const openMin = todayWindow?.closed
      ? canvasStartMin
      : (todayWindow?.dayStartMin ?? canvasStartMin);
    return Math.max(openMin, nowMin - INITIAL_SCROLL_BUFFER_MIN);
  }

  let earliestOpen = Infinity;
  for (const dateKey of visibleDateKeys) {
    const window = operatingWindowsByDateKey[dateKey];
    if (!window || window.closed) {
      continue;
    }
    earliestOpen = Math.min(earliestOpen, window.dayStartMin);
  }

  return Number.isFinite(earliestOpen) ? earliestOpen : canvasStartMin;
}

function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function dayDiff(from: Date, to: Date) {
  const a = startOfLocalDay(from).getTime();
  const b = startOfLocalDay(to).getTime();
  return Math.round((b - a) / 86_400_000);
}

function columnOffsets(variant: TimelineViewVariant): number[] {
  // Peek column on each side of the visible window.
  return variant === "day" ? [-1, 0, 1] : [-1, 0, 1, 2, 3];
}

function buildDays(
  start: Date,
  todayKey: string,
  bookingsByDateKey: Record<string, CalendarBooking[]>,
  operatingWindowsByDateKey: Record<string, DayWindow>,
  variant: TimelineViewVariant,
): DayColumn[] {
  return columnOffsets(variant).map((offset) => {
    const date = addDaysLocal(start, offset);
    const dateKey = dateKeyFromLocalDate(date);
    return {
      date,
      dateKey,
      isToday: dateKey === todayKey,
      bookings: bookingsByDateKey[dateKey] ?? [],
      operatingWindow: operatingWindowsByDateKey[dateKey] ?? {
        dayStartMin: 9 * 60,
        dayEndMin: 17 * 60,
        closed: false,
      },
    };
  });
}

function apptClassName(booking: CalendarBooking, extra = "") {
  const held = booking.status === "held";
  return `sp-three-appt is-${booking.tone}${held ? " is-held" : ""}${extra ? ` ${extra}` : ""}`;
}

function ApptBody({
  booking,
  blockHeight,
  compact,
  dayLayout,
}: {
  booking: CalendarBooking;
  blockHeight: number;
  compact: boolean;
  dayLayout: boolean;
}) {
  if (dayLayout) {
    const showTime = blockHeight > 32;
    return (
      <>
        <span className="sp-three-appt-name">
          {booking.clientName} · {booking.serviceName}
        </span>
        {showTime ? (
          <span className="sp-three-appt-time">
            {formatTimeRange24(booking.startMin, booking.endMin)}
          </span>
        ) : null}
      </>
    );
  }

  return (
    <>
      <span className="sp-three-appt-name">
        {compact ? booking.clientName.split(" ")[0] : booking.clientName}
      </span>
      {blockHeight > 40 ? (
        <span className="sp-three-appt-service">{booking.serviceName}</span>
      ) : null}
      {blockHeight > 60 ? (
        <span className="sp-three-appt-time">
          {formatClock(booking.startMin)}
        </span>
      ) : null}
    </>
  );
}

export function ThreeDayView({
  variant = "3day",
  startDate,
  bookingsByDateKey,
  operatingWindowsByDateKey,
  dayStartMin,
  dayEndMin,
  todayKey,
  nowMin = null,
  onBookingClick,
  onSlotClick,
  onBookingMove,
  onSwipePrev,
  onSwipeNext,
}: ThreeDayViewProps) {
  const isDayVariant = variant === "day";
  const visibleCount = isDayVariant ? 1 : 3;
  const basePxPerMin = isDayVariant ? DAY_PX_PER_MIN : THREE_PX_PER_MIN;
  const minBlockPx = isDayVariant ? MIN_BLOCK_PX_DAY : MIN_BLOCK_PX_THREE;
  const [zoom, setZoomState] = useState(() => readStoredZoom(variant));
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const setZoom = useCallback((next: number | ((prev: number) => number)) => {
    setZoomState((prev) => {
      const value = typeof next === "function" ? next(prev) : next;
      return clampZoom(value);
    });
  }, []);
  const pxPerMin = basePxPerMin * zoom;
  const pxPerMinRef = useRef(pxPerMin);
  pxPerMinRef.current = pxPerMin;
  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const columnsRef = useRef<HTMLDivElement>(null);
  const renderStartRef = useRef(startOfLocalDay(startDate));
  const startDateRef = useRef(startOfLocalDay(startDate));
  const prevPropStartRef = useRef(startOfLocalDay(startDate));
  const animatingRef = useRef(false);
  const pendingRef = useRef<PendingSlide | null>(null);
  const colWidthRef = useRef(0);
  const dragXRef = useRef(0);
  const finishTimerRef = useRef<number | null>(null);
  const onSwipePrevRef = useRef(onSwipePrev);
  const onSwipeNextRef = useRef(onSwipeNext);
  const onBookingMoveRef = useRef(onBookingMove);
  const touchRef = useRef<{
    x: number;
    y: number;
    axis: "x" | "y" | null;
  } | null>(null);
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const slotLongPressTimerRef = useRef<number | null>(null);
  const slotPressRef = useRef<{
    pointerId: number;
    dateKey: string;
    startX: number;
    startY: number;
    clientY: number;
    column: HTMLElement;
  } | null>(null);
  const pressRef = useRef<PressState | null>(null);
  const suppressClickRef = useRef(false);
  const activeDragRef = useRef<ActiveDrag | null>(null);
  const dragListenersRef = useRef<{
    move: (event: PointerEvent) => void;
    up: (event: PointerEvent) => void;
  } | null>(null);
  const edgeTimerRef = useRef<number | null>(null);
  const edgeDirRef = useRef<-1 | 1 | null>(null);
  const initialScrollDoneRef = useRef(false);

  const [renderStart, setRenderStart] = useState(() =>
    startOfLocalDay(startDate),
  );
  const [colWidth, setColWidth] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [animating, setAnimating] = useState(false);
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [edgeHint, setEdgeHint] = useState<-1 | 1 | null>(null);
  const [isPinching, setIsPinching] = useState(false);

  useEffect(() => {
    setZoomState(readStoredZoom(variant));
  }, [variant]);

  useEffect(() => {
    initialScrollDoneRef.current = false;
  }, [variant]);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        `${TIMELINE_ZOOM_STORAGE_KEY}-${variant}`,
        String(zoom),
      );
    } catch {
      /* ignore quota / private mode */
    }
  }, [zoom, variant]);

  useEffect(() => {
    const el = columnsRef.current;
    if (!el) {
      return;
    }
    function onWheel(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) {
        return;
      }
      event.preventDefault();
      const delta = event.deltaY > 0 ? -TIMELINE_ZOOM_STEP : TIMELINE_ZOOM_STEP;
      setZoom((current) => current + delta);
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [setZoom]);

  const span = Math.max(dayEndMin - dayStartMin, 60);
  const height = span * pxPerMin;
  const days = buildDays(
    renderStart,
    todayKey,
    bookingsByDateKey,
    operatingWindowsByDateKey,
    variant,
  );

  const hours: number[] = [];
  for (let min = dayStartMin; min < dayEndMin; min += 60) {
    hours.push(min);
  }

  const centerDateKeys = useMemo(
    () => visibleCenterDateKeys(startDate, variant),
    [startDate, variant],
  );
  const anchorDateKey = centerDateKeys[0] ?? dateKeyFromLocalDate(startDate);
  const anchorWindow = operatingWindowsByDateKey[anchorDateKey];
  const todayWindow = operatingWindowsByDateKey[todayKey];

  useEffect(() => {
    const root = rootRef.current;
    if (!root || initialScrollDoneRef.current) {
      return;
    }
    const scrollEl = root.closest(".sp-today-scroll");
    if (!(scrollEl instanceof HTMLElement)) {
      return;
    }

    const targetMin = resolveInitialScrollMin(
      centerDateKeys,
      operatingWindowsByDateKey,
      todayKey,
      nowMin,
      dayStartMin,
    );
    const top =
      (targetMin - dayStartMin) * pxPerMinRef.current - INITIAL_SCROLL_PADDING_PX;

    requestAnimationFrame(() => {
      scrollEl.scrollTop = Math.max(0, top);
      initialScrollDoneRef.current = true;
    });
  }, [
    centerDateKeys,
    dayStartMin,
    nowMin,
    operatingWindowsByDateKey,
    todayKey,
    variant,
  ]);

  useEffect(() => {
    onSwipePrevRef.current = onSwipePrev;
    onSwipeNextRef.current = onSwipeNext;
    onBookingMoveRef.current = onBookingMove;
  }, [onSwipePrev, onSwipeNext, onBookingMove]);

  useEffect(() => {
    startDateRef.current = startOfLocalDay(startDate);
  }, [startDate]);

  useEffect(() => {
    renderStartRef.current = renderStart;
  }, [renderStart]);

  useEffect(() => {
    activeDragRef.current = activeDrag;
  }, [activeDrag]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) {
      return;
    }
    const measure = () => {
      const next = el.clientWidth / visibleCount;
      if (!Number.isFinite(next) || next <= 0) {
        return;
      }
      colWidthRef.current = next;
      setColWidth(next);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [visibleCount]);

  useEffect(() => {
    return () => {
      if (finishTimerRef.current !== null) {
        window.clearTimeout(finishTimerRef.current);
      }
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
      if (slotLongPressTimerRef.current !== null) {
        window.clearTimeout(slotLongPressTimerRef.current);
      }
      if (edgeTimerRef.current !== null) {
        window.clearTimeout(edgeTimerRef.current);
      }
      const listeners = dragListenersRef.current;
      if (listeners) {
        window.removeEventListener("pointermove", listeners.move);
        window.removeEventListener("pointerup", listeners.up);
      }
    };
  }, []);

  function setDragOffset(next: number) {
    dragXRef.current = next;
    setDragX(next);
  }

  function clearFinishTimer() {
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
  }

  function clearLongPressTimer() {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }

  function clearSlotLongPress() {
    if (slotLongPressTimerRef.current !== null) {
      window.clearTimeout(slotLongPressTimerRef.current);
      slotLongPressTimerRef.current = null;
    }
    slotPressRef.current = null;
  }

  function clearEdgeTimer() {
    if (edgeTimerRef.current !== null) {
      window.clearTimeout(edgeTimerRef.current);
      edgeTimerRef.current = null;
    }
    edgeDirRef.current = null;
  }

  function armFinishTimer() {
    clearFinishTimer();
    finishTimerRef.current = window.setTimeout(() => {
      finishTimerRef.current = null;
      completeTransition();
    }, SLIDE_MS + 80);
  }

  function notifyParent(dir: -1 | 1) {
    if (dir === 1) {
      onSwipeNextRef.current?.();
    } else {
      onSwipePrevRef.current?.();
    }
  }

  function snapTo(date: Date) {
    const next = startOfLocalDay(date);
    renderStartRef.current = next;
    setRenderStart(next);
    setDragOffset(0);
    setAnimating(false);
    animatingRef.current = false;
    pendingRef.current = null;
    clearFinishTimer();
  }

  function completeTransition() {
    if (!animatingRef.current) {
      return;
    }

    const pending = pendingRef.current;
    pendingRef.current = null;
    clearFinishTimer();

    if (!pending) {
      animatingRef.current = false;
      setAnimating(false);
      setDragOffset(0);
      refreshDragAfterSlide();
      return;
    }

    const next = addDaysLocal(renderStartRef.current, pending.dir);
    renderStartRef.current = next;
    setRenderStart(next);
    setAnimating(false);
    setDragOffset(0);
    animatingRef.current = false;

    if (pending.notifyParent) {
      const parent = startDateRef.current;
      if (sameDay(parent, next)) {
        refreshDragAfterSlide();
        return;
      }
      const origin = addDaysLocal(next, -pending.dir);
      if (sameDay(parent, origin)) {
        notifyParent(pending.dir);
        refreshDragAfterSlide();
        return;
      }
      reconcileToParent();
      refreshDragAfterSlide();
      return;
    }

    reconcileToParent();
    refreshDragAfterSlide();
  }

  function reconcileToParent() {
    const target = startDateRef.current;
    const current = renderStartRef.current;
    if (sameDay(current, target)) {
      return;
    }
    const diff = dayDiff(current, target);
    if (Math.abs(diff) === 1) {
      beginSlide(diff as -1 | 1, false);
      return;
    }
    snapTo(target);
  }

  function beginSlide(dir: -1 | 1, notifyParentFlag: boolean) {
    if (animatingRef.current || activeDragRef.current) {
      return;
    }

    const width = colWidthRef.current;
    if (!width) {
      const next = addDaysLocal(renderStartRef.current, dir);
      snapTo(next);
      if (notifyParentFlag) {
        notifyParent(dir);
      }
      return;
    }

    const targetX = dir === 1 ? -width : width;
    animatingRef.current = true;
    pendingRef.current = { dir, notifyParent: notifyParentFlag };

    if (Math.abs(dragXRef.current - targetX) < 1) {
      completeTransition();
      return;
    }

    const fromDrag = Math.abs(dragXRef.current) > 0.5;
    if (fromDrag) {
      setAnimating(true);
      setDragOffset(targetX);
      armFinishTimer();
      return;
    }

    setAnimating(false);
    setDragOffset(0);
    requestAnimationFrame(() => {
      if (!pendingRef.current || !animatingRef.current) {
        return;
      }
      setAnimating(true);
      setDragOffset(targetX);
      armFinishTimer();
    });
  }

  useEffect(() => {
    const nextProp = startOfLocalDay(startDate);
    if (sameDay(prevPropStartRef.current, nextProp)) {
      return;
    }
    prevPropStartRef.current = nextProp;

    if (animatingRef.current || activeDragRef.current) {
      return;
    }
    if (sameDay(renderStartRef.current, nextProp)) {
      return;
    }

    const diff = dayDiff(renderStartRef.current, nextProp);
    if (Math.abs(diff) === 1) {
      beginSlide(diff as -1 | 1, false);
      return;
    }

    snapTo(nextProp);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startDate]);

  function snapStartMin(raw: number, durationMin: number, dateKey: string) {
    const window = operatingWindowsByDateKey[dateKey];
    const opStart = window?.closed ? dayStartMin : (window?.dayStartMin ?? dayStartMin);
    const opEnd = window?.closed ? dayStartMin : (window?.dayEndMin ?? dayEndMin);
    const maxStart = Math.max(opStart, opEnd - Math.max(durationMin, 5));
    const snapped = Math.round(raw / 5) * 5;
    return Math.min(Math.max(snapped, opStart), maxStart);
  }

  function hitTestDrop(
    clientX: number,
    clientY: number,
    grabOffsetY: number,
    durationMin: number,
  ): { dateKey: string; startMin: number } | null {
    const root = columnsRef.current;
    if (!root) {
      return null;
    }
    const cols = root.querySelectorAll<HTMLElement>("[data-date-key]");
    for (const col of cols) {
      const rect = col.getBoundingClientRect();
      // Slight horizontal slop so the finger doesn't have to stay dead-center.
      if (clientX < rect.left - 12 || clientX >= rect.right + 12) {
        continue;
      }
      const dateKey = col.dataset.dateKey;
      if (!dateKey) {
        continue;
      }
      const y = clientY - rect.top - grabOffsetY;
      const raw = dayStartMin + y / pxPerMinRef.current;
      return {
        dateKey,
        startMin: snapStartMin(raw, durationMin, dateKey),
      };
    }
    return null;
  }

  function getEdgeDir(clientX: number): -1 | 1 | null {
    const viewport = viewportRef.current;
    if (!viewport) {
      return null;
    }
    const rect = viewport.getBoundingClientRect();
    if (rect.width <= 0) {
      return null;
    }
    if (clientX >= rect.right - EDGE_ZONE_PX) {
      return 1;
    }
    if (clientX <= rect.left + EDGE_ZONE_PX) {
      return -1;
    }
    return null;
  }

  function refreshDragAfterSlide() {
    const drag = activeDragRef.current;
    if (!drag) {
      setEdgeHint(null);
      return;
    }
    const drop = hitTestDrop(
      drag.clientX,
      drag.clientY,
      drag.grabOffsetY,
      drag.durationMin,
    );
    if (drop) {
      const next: ActiveDrag = {
        ...drag,
        previewDateKey: drop.dateKey,
        previewStartMin: drop.startMin,
      };
      activeDragRef.current = next;
      setActiveDrag(next);
    }
    const edge = getEdgeDir(drag.clientX);
    setEdgeHint(edge);
    if (edge) {
      armEdgeAdvance(edge, true);
    }
  }

  function beginSlideDuringDrag(dir: -1 | 1) {
    if (animatingRef.current || !activeDragRef.current) {
      return;
    }

    clearEdgeTimer();
    const width = colWidthRef.current;
    if (!width) {
      const next = addDaysLocal(renderStartRef.current, dir);
      snapTo(next);
      notifyParent(dir);
      refreshDragAfterSlide();
      return;
    }

    animatingRef.current = true;
    pendingRef.current = { dir, notifyParent: true };
    setAnimating(true);
    setDragOffset(dir === 1 ? -width : width);
    armFinishTimer();
  }

  function armEdgeAdvance(dir: -1 | 1, isRepeat = false) {
    if (edgeDirRef.current === dir && edgeTimerRef.current !== null) {
      return;
    }
    clearEdgeTimer();
    edgeDirRef.current = dir;
    const delay = isRepeat ? EDGE_REPEAT_MS : EDGE_HOLD_MS;
    edgeTimerRef.current = window.setTimeout(() => {
      edgeTimerRef.current = null;
      edgeDirRef.current = null;

      const drag = activeDragRef.current;
      if (!drag) {
        setEdgeHint(null);
        return;
      }
      if (animatingRef.current) {
        armEdgeAdvance(dir, true);
        return;
      }
      if (getEdgeDir(drag.clientX) !== dir) {
        setEdgeHint(null);
        return;
      }
      beginSlideDuringDrag(dir);
    }, delay);
  }

  function detachDragListeners() {
    const listeners = dragListenersRef.current;
    if (!listeners) {
      return;
    }
    window.removeEventListener("pointermove", listeners.move);
    window.removeEventListener("pointerup", listeners.up);
    dragListenersRef.current = null;
  }

  function releasePressCapture() {
    const press = pressRef.current;
    if (!press) {
      return;
    }
    try {
      if (press.target.hasPointerCapture(press.pointerId)) {
        press.target.releasePointerCapture(press.pointerId);
      }
    } catch {
      // ignore
    }
  }

  /** Clear any stuck drag/press so the next long-press can start. */
  function forceResetGesture() {
    clearLongPressTimer();
    clearSlotLongPress();
    clearEdgeTimer();
    detachDragListeners();
    releasePressCapture();
    pressRef.current = null;
    activeDragRef.current = null;
    setActiveDrag(null);
    setEdgeHint(null);
    suppressClickRef.current = false;
  }

  function attachDragListeners(pointerId: number) {
    detachDragListeners();
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerId || !activeDragRef.current) {
        return;
      }
      event.preventDefault();
      updateBookingDrag(event.clientX, event.clientY);
    };
    // Only pointerup — pointercancel on unmount was killing the gesture.
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) {
        return;
      }
      endBookingDrag();
    };
    dragListenersRef.current = { move, up };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
  }

  function beginBookingDrag(press: PressState) {
    clearLongPressTimer();
    suppressClickRef.current = true;
    touchRef.current = null;

    const drop =
      hitTestDrop(
        press.startX,
        press.startY,
        press.grabOffsetY,
        press.booking.endMin - press.booking.startMin,
      ) ?? {
        dateKey: press.originDateKey,
        startMin: press.booking.startMin,
      };

    const next: ActiveDrag = {
      booking: press.booking,
      originDateKey: press.originDateKey,
      durationMin: press.booking.endMin - press.booking.startMin,
      grabOffsetY: press.grabOffsetY,
      width: press.width,
      height: press.height,
      clientX: press.startX,
      clientY: press.startY,
      previewDateKey: drop.dateKey,
      previewStartMin: drop.startMin,
    };
    activeDragRef.current = next;
    setActiveDrag(next);

    try {
      press.target.setPointerCapture(press.pointerId);
    } catch {
      // ignore
    }
    attachDragListeners(press.pointerId);

    try {
      navigator.vibrate?.(12);
    } catch {
      // ignore
    }
  }

  function updateBookingDrag(clientX: number, clientY: number) {
    const current = activeDragRef.current;
    if (!current) {
      return;
    }
    const drop = hitTestDrop(
      clientX,
      clientY,
      current.grabOffsetY,
      current.durationMin,
    );
    const next: ActiveDrag = {
      ...current,
      clientX,
      clientY,
      previewDateKey: drop?.dateKey ?? current.previewDateKey,
      previewStartMin: drop?.startMin ?? current.previewStartMin,
    };
    activeDragRef.current = next;
    setActiveDrag(next);

    const edge = animatingRef.current ? null : getEdgeDir(clientX);
    setEdgeHint(edge);
    if (edge) {
      armEdgeAdvance(edge);
    } else {
      clearEdgeTimer();
    }
  }

  function endBookingDrag() {
    clearLongPressTimer();
    clearEdgeTimer();
    detachDragListeners();
    releasePressCapture();

    const drag = activeDragRef.current;
    pressRef.current = null;
    activeDragRef.current = null;
    setActiveDrag(null);
    setEdgeHint(null);

    if (!drag) {
      return;
    }

    const unchanged =
      drag.previewDateKey === drag.originDateKey &&
      drag.previewStartMin === drag.booking.startMin;
    if (unchanged) {
      return;
    }

    onBookingMoveRef.current?.(drag.booking, {
      dateKey: drag.previewDateKey,
      startMin: drag.previewStartMin,
    });
  }

  function cancelPress() {
    clearLongPressTimer();
    releasePressCapture();
    pressRef.current = null;
  }

  function handleApptPointerDown(
    event: ReactPointerEvent<HTMLButtonElement>,
    booking: CalendarBooking,
    dateKey: string,
  ) {
    if (event.button !== 0) {
      return;
    }

    // Recover from a stuck previous gesture so drag doesn't "work once".
    if (activeDragRef.current || dragListenersRef.current || pressRef.current) {
      forceResetGesture();
    }
    if (animatingRef.current) {
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    pressRef.current = {
      booking,
      originDateKey: dateKey,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      grabOffsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      target: event.currentTarget,
    };
    suppressClickRef.current = false;

    clearLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      const press = pressRef.current;
      if (!press || press.pointerId !== event.pointerId) {
        return;
      }
      beginBookingDrag(press);
    }, LONG_PRESS_MS);
  }

  function handleApptPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    if (activeDragRef.current) {
      // Prefer window listener; keep button path as fallback.
      event.preventDefault();
      updateBookingDrag(event.clientX, event.clientY);
      return;
    }

    const press = pressRef.current;
    if (!press || press.pointerId !== event.pointerId) {
      return;
    }

    const dx = event.clientX - press.startX;
    const dy = event.clientY - press.startY;
    if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_PX) {
      cancelPress();
    }
  }

  function handleApptPointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    const press = pressRef.current;
    if (activeDragRef.current) {
      if (!press || press.pointerId === event.pointerId) {
        endBookingDrag();
      }
      return;
    }
    if (press && press.pointerId === event.pointerId) {
      cancelPress();
    }
  }

  function minutesFromY(clientY: number, el: HTMLElement): number | null {
    const rect = el.getBoundingClientRect();
    const y = clientY - rect.top;
    const raw = dayStartMin + y / pxPerMinRef.current;
    const snapped = Math.round(raw / 5) * 5;
    return Math.min(Math.max(snapped, dayStartMin), dayEndMin - 5);
  }

  function handleSlotPointerDown(
    event: ReactPointerEvent<HTMLDivElement>,
    dateKey: string,
  ) {
    if (
      !onSlotClick ||
      event.button !== 0 ||
      activeDragRef.current ||
      animatingRef.current
    ) {
      return;
    }
    if ((event.target as HTMLElement).closest(".sp-three-appt")) {
      return;
    }

    clearSlotLongPress();
    const column = event.currentTarget;
    slotPressRef.current = {
      pointerId: event.pointerId,
      dateKey,
      startX: event.clientX,
      startY: event.clientY,
      clientY: event.clientY,
      column,
    };

    slotLongPressTimerRef.current = window.setTimeout(() => {
      slotLongPressTimerRef.current = null;
      const press = slotPressRef.current;
      slotPressRef.current = null;
      if (!press || !onSlotClick || activeDragRef.current) {
        return;
      }
      const minutes = minutesFromY(press.clientY, press.column);
      const window = operatingWindowsByDateKey[press.dateKey];
      if (
        minutes !== null &&
        window &&
        isWithinOperatingHours(window, minutes)
      ) {
        try {
          navigator.vibrate?.(10);
        } catch {
          // ignore
        }
        onSlotClick(press.dateKey, minutes);
      }
    }, SLOT_LONG_PRESS_MS);
  }

  function handleSlotPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const press = slotPressRef.current;
    if (!press || press.pointerId !== event.pointerId) {
      return;
    }
    const dx = event.clientX - press.startX;
    const dy = event.clientY - press.startY;
    if (Math.hypot(dx, dy) > SLOT_LONG_PRESS_MOVE_PX) {
      clearSlotLongPress();
    }
  }

  function handleSlotPointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    const press = slotPressRef.current;
    if (!press || press.pointerId !== event.pointerId) {
      return;
    }
    clearSlotLongPress();
  }

  function handleTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (animatingRef.current || activeDragRef.current) {
      return;
    }
    if (event.touches.length === 2) {
      const first = event.touches[0];
      const second = event.touches[1];
      if (!first || !second) {
        return;
      }
      pinchRef.current = {
        dist: touchDistance(first, second),
        zoom: zoomRef.current,
      };
      setIsPinching(true);
      touchRef.current = null;
      clearSlotLongPress();
      return;
    }
    if ((event.target as HTMLElement).closest(".sp-three-appt")) {
      return;
    }
    const touch = event.touches[0];
    if (!touch) {
      return;
    }
    touchRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      axis: null,
    };
  }

  function handleTouchMove(event: TouchEvent<HTMLDivElement>) {
    if (activeDragRef.current) {
      return;
    }

    if (event.touches.length === 2 && pinchRef.current) {
      event.preventDefault();
      const first = event.touches[0];
      const second = event.touches[1];
      if (!first || !second) {
        return;
      }
      const dist = touchDistance(first, second);
      if (pinchRef.current.dist <= 0) {
        return;
      }
      const scale = dist / pinchRef.current.dist;
      setZoom(pinchRef.current.zoom * scale);
      return;
    }

    if (pinchRef.current) {
      return;
    }

    const state = touchRef.current;
    const touch = event.touches[0];
    if (!state || !touch || animatingRef.current) {
      return;
    }

    const dx = touch.clientX - state.x;
    const dy = touch.clientY - state.y;

    if (!state.axis) {
      if (Math.abs(dx) < SWIPE_LOCK_PX && Math.abs(dy) < SWIPE_LOCK_PX) {
        return;
      }
      state.axis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
      touchRef.current = state;
      // Swipe or scroll started — don't create a booking from this press.
      clearSlotLongPress();
    }

    if (state.axis !== "x") {
      return;
    }

    const width = colWidthRef.current || colWidth;
    const max = width > 0 ? width * 1.05 : 120;
    setDragOffset(Math.max(-max, Math.min(max, dx)));
  }

  function handleTouchEnd(event: TouchEvent<HTMLDivElement>) {
    if (event.touches.length < 2) {
      pinchRef.current = null;
      setIsPinching(false);
    }
    if (activeDragRef.current) {
      return;
    }
    const state = touchRef.current;
    touchRef.current = null;
    if (!state || state.axis !== "x" || animatingRef.current) {
      if (!animatingRef.current && Math.abs(dragXRef.current) > 0) {
        setDragOffset(0);
      }
      return;
    }

    const width = colWidthRef.current || colWidth;
    const threshold = Math.max(
      SWIPE_THRESHOLD_MIN,
      width * SWIPE_THRESHOLD_RATIO,
    );
    const offset = dragXRef.current;

    if (offset <= -threshold) {
      beginSlide(1, true);
      return;
    }
    if (offset >= threshold) {
      beginSlide(-1, true);
      return;
    }

    if (Math.abs(offset) < 2) {
      setDragOffset(0);
      return;
    }

    animatingRef.current = true;
    pendingRef.current = null;
    setAnimating(true);
    setDragOffset(0);
    armFinishTimer();
  }

  function handleTrackTransitionEnd(event: TransitionEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.propertyName !== "transform") {
      return;
    }
    completeTransition();
  }

  const showNow =
    nowMin !== null && nowMin >= dayStartMin && nowMin <= dayEndMin;

  const peekPercent = isDayVariant ? 100 / 3 : 20;
  const baseShift = colWidth > 0 ? -colWidth : null;
  const trackStyle = {
    transform:
      baseShift === null
        ? `translate3d(calc(-${peekPercent}% + ${dragX}px), 0, 0)`
        : `translate3d(${baseShift + dragX}px, 0, 0)`,
    transition: animating
      ? `transform ${SLIDE_MS}ms cubic-bezier(0.22, 0.8, 0.24, 1)`
      : "none",
  } satisfies CSSProperties;

  return (
    <div
      ref={rootRef}
      className={[
        "sp-three-day",
        isDayVariant ? "is-day-variant" : "",
        activeDrag ? "is-booking-drag" : "",
        edgeHint === 1 ? "is-edge-next" : "",
        edgeHint === -1 ? "is-edge-prev" : "",
        isPinching ? "is-pinching" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {isDayVariant ? null : (
        <div className="sp-three-header-row">
          <div className="sp-three-header-spacer" aria-hidden />
          <div className="sp-three-slide-viewport">
            <div className="sp-three-slide-track" style={trackStyle}>
              {days.map((day) => (
                <div
                  key={`h-${day.dateKey}`}
                  className={
                    day.isToday
                      ? "sp-three-day-header is-today"
                      : "sp-three-day-header"
                  }
                >
                  <span>
                    {day.date.toLocaleDateString("en-US", { weekday: "short" })}
                  </span>
                  <span className="sp-three-day-num">{day.date.getDate()}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="sp-three-body-row" ref={columnsRef}>
        <div className="sp-three-time-labels" aria-hidden>
          {hours.map((min) => (
            <div
              key={min}
              className="sp-three-time-label"
              style={{ height: 60 * pxPerMin }}
            >
              {hourLabel(min)}
            </div>
          ))}
        </div>

        <div className="sp-three-slide-viewport" ref={viewportRef}>
          <div
            className="sp-three-slide-track"
            style={trackStyle}
            onTransitionEnd={handleTrackTransitionEnd}
          >
            {days.map((day) => (
              <div
                key={`c-${day.dateKey}`}
                className="sp-three-day-col"
                data-date-key={day.dateKey}
                style={{ height }}
                onPointerDown={(event) =>
                  handleSlotPointerDown(event, day.dateKey)
                }
                onPointerMove={handleSlotPointerMove}
                onPointerUp={handleSlotPointerEnd}
                onPointerCancel={handleSlotPointerEnd}
              >
                {closedBandsForDay(
                  dayStartMin,
                  dayEndMin,
                  day.operatingWindow,
                ).map((band) => (
                  <div
                    key={`${band.startMin}-${band.endMin}`}
                    className="sp-three-closed-band"
                    style={{
                      top: (band.startMin - dayStartMin) * pxPerMin,
                      height: (band.endMin - band.startMin) * pxPerMin,
                    }}
                    aria-hidden
                  />
                ))}

                {hours.map((min) => (
                  <div
                    key={min}
                    className="sp-three-grid-line"
                    style={{ top: (min - dayStartMin) * pxPerMin }}
                  />
                ))}

                {day.isToday && showNow ? (
                  <div
                    className="sp-three-now-line"
                    style={{ top: (nowMin! - dayStartMin) * pxPerMin }}
                    aria-hidden
                  >
                    <i className="sp-three-now-dot" />
                  </div>
                ) : null}

                {activeDrag &&
                activeDrag.previewDateKey === day.dateKey &&
                (activeDrag.previewDateKey !== activeDrag.originDateKey ||
                  activeDrag.previewStartMin !==
                    activeDrag.booking.startMin) ? (
                  <div
                    className={apptClassName(
                      activeDrag.booking,
                      "is-drop-preview",
                    )}
                    style={{
                      top:
                        (activeDrag.previewStartMin - dayStartMin) * pxPerMin,
                      height: activeDrag.height,
                    }}
                    aria-hidden
                  />
                ) : null}

                {day.bookings.map((booking) => {
                  const top = (booking.startMin - dayStartMin) * pxPerMin;
                  const natural =
                    (booking.endMin - booking.startMin) * pxPerMin;
                  const blockHeight = Math.max(natural - 3, minBlockPx);
                  const isDraggingThis =
                    activeDrag?.booking.id === booking.id &&
                    activeDrag.originDateKey === day.dateKey;

                  return (
                    <button
                      key={booking.id}
                      type="button"
                      className={apptClassName(
                        booking,
                        isDraggingThis ? "is-drag-origin is-drag-source" : "",
                      )}
                      style={{ top, height: blockHeight }}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (suppressClickRef.current) {
                          suppressClickRef.current = false;
                          return;
                        }
                        onBookingClick?.(booking);
                      }}
                      onPointerDown={(event) =>
                        handleApptPointerDown(event, booking, day.dateKey)
                      }
                      onPointerMove={handleApptPointerMove}
                      onPointerUp={handleApptPointerUp}
                      onPointerCancel={(event) => {
                        // Don't abort an active drag — some browsers fire
                        // cancel spuriously; pointerup / forceReset handle it.
                        if (activeDragRef.current) {
                          return;
                        }
                        handleApptPointerUp(event);
                      }}
                    >
                      <ApptBody
                        booking={booking}
                        blockHeight={blockHeight}
                        compact={!isDayVariant}
                        dayLayout={isDayVariant}
                      />
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {activeDrag ? (
        <div
          className={apptClassName(activeDrag.booking, "is-dragging")}
          style={{
            position: "fixed",
            left: activeDrag.clientX - activeDrag.width / 2,
            top: activeDrag.clientY - activeDrag.grabOffsetY,
            width: activeDrag.width,
            height: activeDrag.height,
            zIndex: 40,
            pointerEvents: "none",
          }}
        >
          <ApptBody
            booking={{
              ...activeDrag.booking,
              startMin: activeDrag.previewStartMin,
              endMin: activeDrag.previewStartMin + activeDrag.durationMin,
              dateKey: activeDrag.previewDateKey,
            }}
            blockHeight={activeDrag.height}
            compact={!isDayVariant}
            dayLayout={isDayVariant}
          />
        </div>
      ) : null}
    </div>
  );
}
