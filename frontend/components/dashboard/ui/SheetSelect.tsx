"use client";

import { Check, ChevronRight, type LucideIcon } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from "react";
import { createPortal } from "react-dom";

export type SheetSelectOption = {
  value: string;
  label: string;
  hint?: string;
};

type SheetSelectProps = {
  label: string;
  value: string;
  options: SheetSelectOption[];
  placeholder: string;
  disabled?: boolean;
  required?: boolean;
  emptyMessage?: string;
  icon?: LucideIcon;
  onChange: (value: string) => void;
  triggerRef?: Ref<HTMLButtonElement>;
};

type MenuStyle = CSSProperties & {
  "--sp-select-origin-x"?: string;
};

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (!ref) {
    return;
  }
  if (typeof ref === "function") {
    ref(value);
    return;
  }
  ref.current = value;
}

export function SheetSelect({
  label,
  value,
  options,
  placeholder,
  disabled = false,
  required = false,
  emptyMessage = "No options",
  icon: Icon,
  onChange,
  triggerRef,
}: SheetSelectProps) {
  const listboxId = useId();
  const labelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<MenuStyle | null>(null);
  const [mounted, setMounted] = useState(false);

  const selected = options.find((option) => option.value === value) ?? null;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }

    function onPointerDown(event: MouseEvent | TouchEvent) {
      const root = rootRef.current;
      const menu = menuRef.current;
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (root?.contains(target) || menu?.contains(target)) {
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
      const width = Math.min(
        Math.max(rect.width, 200),
        Math.max(200, window.innerWidth - 24),
      );
      const maxHeight = Math.min(280, window.innerHeight * 0.5);
      const roomRight = window.innerWidth - rect.right - gap - 12;
      const roomLeft = rect.left - gap - 12;
      // Prefer right; only flip left when right truly doesn't fit.
      const openLeft = roomRight < Math.min(width, 160) && roomLeft > roomRight;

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
    const frame = window.requestAnimationFrame(() => {
      placeMenu();
      const selectedOption = menuRef.current?.querySelector(
        '[aria-selected="true"]',
      );
      if (selectedOption instanceof HTMLElement) {
        selectedOption.scrollIntoView({ block: "nearest" });
      }
    });
    window.addEventListener("resize", placeMenu);
    window.addEventListener("scroll", placeMenu, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", placeMenu);
      window.removeEventListener("scroll", placeMenu, true);
    };
  }, [open, options.length]);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  const menu =
    open && mounted
      ? createPortal(
          <ul
            ref={menuRef}
            id={listboxId}
            className="sp-select-menu"
            role="listbox"
            aria-labelledby={labelId}
            style={menuStyle ?? { position: "fixed", visibility: "hidden" }}
          >
            {options.length === 0 ? (
              <li className="sp-select-empty" role="presentation">
                {emptyMessage}
              </li>
            ) : (
              options.map((option) => {
                const active = option.value === value;
                return (
                  <li key={option.value} role="presentation">
                    <button
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={
                        active
                          ? "sp-select-option is-selected"
                          : "sp-select-option"
                      }
                      onClick={() => {
                        onChange(option.value);
                        setOpen(false);
                      }}
                    >
                      <span className="sp-select-option-copy">
                        <span className="sp-select-option-label">
                          {option.label}
                        </span>
                        {option.hint ? (
                          <span className="sp-select-option-hint">
                            {option.hint}
                          </span>
                        ) : null}
                      </span>
                      {active ? (
                        <Check size={16} strokeWidth={2.25} aria-hidden />
                      ) : null}
                    </button>
                  </li>
                );
              })
            )}
          </ul>,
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
          ref={(node) => {
            buttonRef.current = node;
            assignRef(triggerRef, node);
          }}
          type="button"
          className={
            selected ? "sp-select-trigger" : "sp-select-trigger is-placeholder"
          }
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-labelledby={labelId}
          aria-controls={listboxId}
          disabled={disabled}
          onClick={() => setOpen((current) => !current)}
        >
          {Icon ? (
            <Icon
              className="sp-select-leading-icon"
              size={17}
              strokeWidth={2}
              aria-hidden
            />
          ) : null}
          <span className="sp-select-trigger-text">
            {selected ? (
              <span className="sp-select-trigger-label">
                {selected.hint
                  ? `${selected.label} · ${selected.hint}`
                  : selected.label}
              </span>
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
