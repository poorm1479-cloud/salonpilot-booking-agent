"use client";

import { CalendarDays, ChevronRight } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";

import { MonthCalendar } from "@/components/dashboard/today/MonthCalendar";
import { dateFromDateKey, dateKeyFromLocalDate } from "@/lib/supabase/bookings";

type SheetDatePickerProps = {
  label: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  onChange: (dateKey: string) => void;
};

type MenuStyle = CSSProperties & {
  "--sp-select-origin-x"?: string;
};

function formatTriggerLabel(dateKey: string): { label: string; hint: string } {
  const date = dateFromDateKey(dateKey);
  return {
    label: new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(date),
    hint: new Intl.DateTimeFormat("en-US", {
      year: "numeric",
    }).format(date),
  };
}

export function SheetDatePicker({
  label,
  value,
  placeholder = "Choose a date",
  disabled = false,
  required = false,
  onChange,
}: SheetDatePickerProps) {
  const labelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [menuStyle, setMenuStyle] = useState<MenuStyle | null>(null);
  const [viewMonth, setViewMonth] = useState(() =>
    value ? dateFromDateKey(value) : new Date(),
  );

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!value) {
      return;
    }
    const next = dateFromDateKey(value);
    setViewMonth(new Date(next.getFullYear(), next.getMonth(), 1));
  }, [value]);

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
      const width = Math.min(372, window.innerWidth - 24);
      const maxHeight = Math.min(440, window.innerHeight - 24);
      const roomRight = window.innerWidth - rect.right - gap - 12;
      const roomLeft = rect.left - gap - 12;
      const openLeft = roomRight < width && roomLeft > roomRight;

      const menuHeight = Math.min(menu.scrollHeight || maxHeight, maxHeight);
      let top = rect.top;
      if (top + menuHeight > window.innerHeight - 12) {
        top = Math.max(12, window.innerHeight - menuHeight - 12);
      }

      const next: MenuStyle = {
        position: "fixed",
        top,
        width,
        maxHeight,
        zIndex: 80,
        "--sp-select-origin-x": openLeft ? "8px" : "-8px",
      };

      if (openLeft) {
        next.right = window.innerWidth - rect.left + gap;
        next.left = "auto";
      } else {
        next.left = Math.min(rect.right + gap, window.innerWidth - width - 12);
        next.right = "auto";
      }

      setMenuStyle(next);
    }

    placeMenu();
    const frame = window.requestAnimationFrame(placeMenu);
    window.addEventListener("resize", placeMenu);
    window.addEventListener("scroll", placeMenu, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", placeMenu);
      window.removeEventListener("scroll", placeMenu, true);
    };
  }, [open, viewMonth]);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  const selected = value ? formatTriggerLabel(value) : null;
  const selectedDate = value ? dateFromDateKey(value) : new Date();

  const menu =
    open && mounted
      ? createPortal(
          <div
            ref={menuRef}
            className="sp-select-menu sp-date-picker-menu"
            role="dialog"
            aria-labelledby={labelId}
            style={menuStyle ?? { position: "fixed", visibility: "hidden" }}
          >
            <MonthCalendar
              month={viewMonth}
              selected={selectedDate}
              onMonthChange={setViewMonth}
              onSelect={(date) => {
                onChange(dateKeyFromLocalDate(date));
                setOpen(false);
              }}
            />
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
            selected ? "sp-select-trigger" : "sp-select-trigger is-placeholder"
          }
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-labelledby={labelId}
          disabled={disabled}
          onClick={() => setOpen((current) => !current)}
        >
          <CalendarDays
            className="sp-select-leading-icon"
            size={17}
            strokeWidth={2}
            aria-hidden
          />
          <span className="sp-select-trigger-text">
            {selected ? (
              <span className="sp-select-trigger-label">{selected.label}</span>
            ) : (
              <span className="sp-select-trigger-label">{placeholder}</span>
            )}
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
