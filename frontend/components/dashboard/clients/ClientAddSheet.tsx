"use client";

import { useEffect, useId, useRef, useState } from "react";

import type { ClientFormInput, SalonClient } from "@/lib/clients-api";

type ClientAddSheetProps = {
  open: boolean;
  mode: "create" | "edit";
  initialClient?: SalonClient | null;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: ClientFormInput) => void | Promise<void>;
};

export function ClientAddSheet({
  open,
  mode,
  initialClient = null,
  saving,
  error,
  onClose,
  onSubmit,
}: ClientAddSheetProps) {
  const titleId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("+1 ");
  const [memo, setMemo] = useState("");

  useEffect(() => {
    if (!open) {
      return;
    }
    if (mode === "edit" && initialClient) {
      setName(initialClient.name);
      setPhone(initialClient.phone || "+1 ");
      setMemo(initialClient.memo);
    } else {
      setName("");
      setPhone("+1 ");
      setMemo("");
    }
    const frame = window.requestAnimationFrame(() => {
      nameRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, mode, initialClient]);

  useEffect(() => {
    if (!open) {
      return;
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, saving]);

  if (!open) {
    return null;
  }

  const title = mode === "edit" ? "Edit client" : "Add client";
  const submitLabel = saving
    ? "Saving…"
    : mode === "edit"
      ? "Save changes"
      : "Save client";

  return (
    <div className="sp-sheet-root">
      <button
        type="button"
        className="sp-sheet-backdrop"
        aria-label={mode === "edit" ? "Close edit client" : "Close add client"}
        disabled={saving}
        onClick={onClose}
      />
      <div
        className="sp-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="sp-sheet-handle" aria-hidden />
        <header className="sp-sheet-header">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="sp-text-link"
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </button>
        </header>

        <form
          className="sp-sheet-form"
          onSubmit={(event) => {
            event.preventDefault();
            void onSubmit({
              name: name.trim(),
              phone: phone.trim(),
              memo: memo.trim(),
            });
          }}
        >
          <label className="sp-field">
            <span>Name</span>
            <input
              ref={nameRef}
              name="name"
              autoComplete="name"
              placeholder="Jane Smith"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              disabled={saving}
            />
          </label>

          <label className="sp-field">
            <span>Phone</span>
            <input
              name="phone"
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              placeholder="415 555 0100"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              required
              disabled={saving}
            />
          </label>

          <label className="sp-field">
            <span>Memo</span>
            <textarea
              name="memo"
              placeholder="Preferences, allergies, notes…"
              value={memo}
              onChange={(event) => setMemo(event.target.value)}
              rows={4}
              disabled={saving}
            />
          </label>

          {error ? <p className="sp-field-error">{error}</p> : null}

          <div className="sp-sheet-actions">
            <button
              type="button"
              className="sp-btn sp-btn-ghost"
              disabled={saving}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="sp-btn sp-btn-primary"
              disabled={
                saving ||
                !name.trim() ||
                phone.replace(/\D/g, "").replace(/^1/, "").length < 10
              }
            >
              {submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
