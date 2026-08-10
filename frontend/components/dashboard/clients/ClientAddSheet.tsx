"use client";

import { useEffect, useId, useRef, useState } from "react";

import type { ClientFormInput, ClientTag } from "@/lib/clients-api";

type ClientAddSheetProps = {
  open: boolean;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: ClientFormInput) => void | Promise<void>;
};

const TAG_OPTIONS: { id: ClientTag; label: string }[] = [
  { id: "vip", label: "VIP" },
  { id: "new", label: "New" },
  { id: "regular", label: "Regular" },
];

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
  const [tags, setTags] = useState<ClientTag[]>([]);
  const [memo, setMemo] = useState("");

  useEffect(() => {
    if (!open) {
      return;
    }
    setName("");
    setPhone("+1 ");
    setEmail("");
    setBirthday("");
    setTags([]);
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

  function toggleTag(tag: ClientTag) {
    setTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag],
    );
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
              tags,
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

          <div className="sp-field">
            <span>Tags</span>
            <div className="sp-tag-select">
              {TAG_OPTIONS.map((tag) => (
                <button
                  key={tag.id}
                  type="button"
                  className={
                    tags.includes(tag.id)
                      ? "sp-tag-option is-selected"
                      : "sp-tag-option"
                  }
                  disabled={saving}
                  onClick={() => toggleTag(tag.id)}
                >
                  {tag.label}
                </button>
              ))}
            </div>
          </div>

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
                phone.replace(/\D/g, "").replace(/^1/, "").length < 10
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
