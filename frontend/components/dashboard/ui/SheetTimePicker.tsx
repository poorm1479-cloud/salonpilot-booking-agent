"use client";

import { Check, ChevronRight, Clock3 } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";

import {
  formatClock,
  minutesToTimeInputValue,
  parseTimeInputToMin,
} from "@/lib/supabase/bookings";

type SheetTimePickerProps = {
  label: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  onChange: (timeValue: string) => void;
};

type MenuStyle = CSSProperties & {
  "--sp-select-origin-x"?: string;
};

type TimeParts = {
  hour12: number;
  minute: number;
  period: "AM" | "PM";
};

const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
const PERIODS: Array<"AM" | "PM"> = ["AM", "PM"];

function parseParts(value: string): TimeParts {
  const total = parseTimeInputToMin(value);
  const safe = total === null ? 9 * 60 : total;
  const hour24 = Math.floor(safe / 60) % 24;
  const minute = Math.round((safe % 60) / 5) * 5;
  const period: "AM" | "PM" = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return {
    hour12,
    minute: minute === 60 ? 0 : minute,
    period,
  };
}

function toValue(parts: TimeParts): string {
  let hour24 = parts.hour12 % 12;
  if (parts.period === "PM") {
    hour24 += 12;
  }
  return minutesToTimeInputValue(hour24 * 60 + parts.minute);
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function SheetTimePicker({
  label,
  value,
  placeholder = "Choose a time",
  disabled = false,
  required = false,
  onChange,
}: SheetTimePickerProps) {
  const labelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const hourListRef = useRef<HTMLDivElement>(null);
  const minuteListRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [menuStyle, setMenuStyle] = useState<MenuStyle | null>(null);
  const [draft, setDraft] = useState<TimeParts>(() => parseParts(value));

  const selectedMin = parseTimeInputToMin(value);
  const displayLabel =
    selectedMin !== null ? formatClock(selectedMin) : placeholder;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (open) {
      setDraft(parseParts(value));
    }
  }, [open, value]);

  useEffect(() => {
    if (!open) {
      return;
    }

    function onPointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) {
      setMenuStyle(null);
      return;
    }

    function placeMenu() {
      const button = buttonRef.current;
      const menu = menuRef.current;
      if (!button || !menu) {
        return;
      }

      const rect = button.getBoundingClientRect();
      const gap = 8;
      const width = Math.min(300, window.innerWidth - 24);
      const viewportPad = 12;
      const availableHeight = window.innerHeight - viewportPad * 2;
      const preferredHeight = Math.min(340, availableHeight);
      const measuredHeight = Math.min(
        menu.scrollHeight || preferredHeight,
        preferredHeight,
      );

      // Prefer above the field (near sheet bottom); fall back below.
      const spaceAbove = rect.top - gap - viewportPad;
      const spaceBelow = window.innerHeight - rect.bottom - gap - viewportPad;
      const openAbove =
        spaceAbove >= Math.min(measuredHeight, 240) || spaceAbove > spaceBelow;

      let top: number;
      if (openAbove) {
        top = Math.max(viewportPad, rect.top - gap - measuredHeight);
      } else {
        top = Math.min(
          rect.bottom + gap,
          window.innerHeight - measuredHeight - viewportPad,
        );
      }

      // Keep the panel fully in the viewport horizontally.
      let left = rect.right - width;
      left = Math.min(left, window.innerWidth - width - viewportPad);
      left = Math.max(viewportPad, left);

      setMenuStyle({
        position: "fixed",
        top,
        left,
        width,
        maxHeight: preferredHeight,
        zIndex: 80,
        "--sp-select-origin-x": "0px",
      });
    }

    function scrollSelectedIntoList(listRoot: HTMLDivElement | null) {
      const list = listRoot?.querySelector(".sp-time-picker-list");
      const selected = listRoot?.querySelector(
        '.sp-time-picker-option[aria-selected="true"]',
      );
      if (!(list instanceof HTMLElement) || !(selected instanceof HTMLElement)) {
        return;
      }
      const listRect = list.getBoundingClientRect();
      const itemRect = selected.getBoundingClientRect();
      const delta =
        itemRect.top +
        itemRect.height / 2 -
        (listRect.top + listRect.height / 2);
      list.scrollTop += delta;
    }

    placeMenu();
    const frame = window.requestAnimationFrame(() => {
      placeMenu();
      scrollSelectedIntoList(hourListRef.current);
      scrollSelectedIntoList(minuteListRef.current);
    });
    window.addEventListener("resize", placeMenu);
    window.addEventListener("scroll", placeMenu, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", placeMenu);
      window.removeEventListener("scroll", placeMenu, true);
    };
  }, [open]);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  function commit(next: TimeParts) {
    setDraft(next);
    onChange(toValue(next));
  }

  const menu =
    open && mounted
      ? createPortal(
          <div
            ref={menuRef}
            className="sp-select-menu sp-time-picker-menu"
            role="dialog"
            aria-labelledby={labelId}
            style={menuStyle ?? { position: "fixed", visibility: "hidden" }}
          >
            <div className="sp-time-picker-cols">
              <div className="sp-time-picker-col" ref={hourListRef}>
                <p className="sp-time-picker-col-label">Hour</p>
                <div className="sp-time-picker-list" role="listbox" aria-label="Hour">
                  {HOURS.map((hour) => {
                    const active = draft.hour12 === hour;
                    return (
                      <button
                        key={hour}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={
                          active
                            ? "sp-time-picker-option is-selected"
                            : "sp-time-picker-option"
                        }
                        onClick={() => commit({ ...draft, hour12: hour })}
                      >
                        {hour}
                        {active ? <Check size={14} strokeWidth={2.25} aria-hidden /> : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="sp-time-picker-col" ref={minuteListRef}>
                <p className="sp-time-picker-col-label">Min</p>
                <div
                  className="sp-time-picker-list"
                  role="listbox"
                  aria-label="Minute"
                >
                  {MINUTES.map((minute) => {
                    const active = draft.minute === minute;
                    return (
                      <button
                        key={minute}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={
                          active
                            ? "sp-time-picker-option is-selected"
                            : "sp-time-picker-option"
                        }
                        onClick={() => commit({ ...draft, minute })}
                      >
                        {pad2(minute)}
                        {active ? <Check size={14} strokeWidth={2.25} aria-hidden /> : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="sp-time-picker-col">
                <p className="sp-time-picker-col-label"> </p>
                <div
                  className="sp-time-picker-list"
                  role="listbox"
                  aria-label="AM or PM"
                >
                  {PERIODS.map((period) => {
                    const active = draft.period === period;
                    return (
                      <button
                        key={period}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={
                          active
                            ? "sp-time-picker-option is-selected"
                            : "sp-time-picker-option"
                        }
                        onClick={() => commit({ ...draft, period })}
                      >
                        {period}
                        {active ? <Check size={14} strokeWidth={2.25} aria-hidden /> : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <button
              type="button"
              className="sp-time-picker-done"
              onClick={() => setOpen(false)}
            >
              Done
            </button>
          </div>,
          document.body,
        )
      : null;

  return (
    <div
      className={open ? "sp-field sp-field-select-open" : "sp-field"}
      ref={rootRef}
    >
      <span id={labelId}>{label}</span>
      <div className={open ? "sp-select is-open" : "sp-select"}>
        <button
          ref={buttonRef}
          type="button"
          className={
            selectedMin !== null
              ? "sp-select-trigger"
              : "sp-select-trigger is-placeholder"
          }
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-labelledby={labelId}
          disabled={disabled}
          onClick={() => setOpen((current) => !current)}
        >
          <Clock3
            className="sp-select-leading-icon"
            size={17}
            strokeWidth={2}
            aria-hidden
          />
          <span className="sp-select-trigger-text">
            <span className="sp-select-trigger-label">{displayLabel}</span>
          </span>
          <ChevronRight
            className="sp-select-chevron"
            size={18}
            strokeWidth={2}
            aria-hidden
          />
        </button>

        {required ? (
          <input
            tabIndex={-1}
            aria-hidden
            className="sp-select-required"
            value={value}
            required
            onChange={() => undefined}
          />
        ) : null}
      </div>
      {menu}
    </div>
  );
}
