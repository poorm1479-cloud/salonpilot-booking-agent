"use client";

import { useEffect, useId, useRef, useState } from "react";

import { ClientStatusPicker } from "@/components/dashboard/clients/ClientStatusPicker";
import type { ClientFormInput, ClientTag } from "@/lib/supabase/clients";
import { isOptionalEmailValid, tagsFromPrimaryStatus } from "@/lib/supabase/clients";

type ClientAddSheetProps = {
  open: boolean;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: ClientFormInput) => void | Promise<void>;
};

export function ClientAddSheet({
  open,
  saving,
  error,
  onClose,
  onSubmit,
}: ClientAddSheetProps) {
  const titleId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("+1 ");
  const [email, setEmail] = useState("");
  const [birthday, setBirthday] = useState("");
  const [status, setStatus] = useState<ClientTag | null>(null);
  const [memo, setMemo] = useState("");

  useEffect(() => {
    if (!open) {
      return;
    }
    setName("");
    setPhone("+1 ");
    setEmail("");
    setBirthday("");
    setStatus(null);
    setMemo("");
    const frame = window.requestAnimationFrame(() => {
      nameRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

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

  return (
    <div className="sp-sheet-root">
      <button
        type="button"
        className="sp-sheet-backdrop"
        aria-label="Close add client"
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
          <h2 id={titleId}>New Client</h2>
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
            const notes = memo.trim();
            const preferences = notes
              .split(/\n+/)
              .map((item) => item.trim())
              .filter(Boolean);
            void onSubmit({
              name: name.trim(),
              phone: phone.trim(),
              email: email.trim(),
              birthday: birthday.trim(),
              tags: tagsFromPrimaryStatus(status),
              preferences,
              memo: notes,
            });
          }}
        >
          <label className="sp-field">
            <span>Name</span>
            <input
              ref={nameRef}
              name="name"
              autoComplete="name"
              placeholder="Full name"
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
              placeholder="(555) 000-0000"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              required
              disabled={saving}
            />
          </label>

          <label className="sp-field">
            <span>Email</span>
            <input
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="email@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={saving}
            />
          </label>

          <label className="sp-field">
            <span>Birthday</span>
            <input
              name="birthday"
              type="date"
              value={birthday}
              onChange={(event) => setBirthday(event.target.value)}
              disabled={saving}
            />
          </label>

          <ClientStatusPicker
            value={status}
            onChange={setStatus}
            disabled={saving}
          />

          <label className="sp-field">
            <span>Preferences / Notes</span>
            <textarea
              name="memo"
              placeholder="Style preferences, color history, allergies..."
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
                phone.replace(/\D/g, "").replace(/^1/, "").length < 10 ||
                !isOptionalEmailValid(email)
              }
            >
              {saving ? "Saving…" : "Save Client"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
