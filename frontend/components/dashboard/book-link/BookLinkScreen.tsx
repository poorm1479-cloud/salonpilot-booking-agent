"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Check, Copy, ExternalLink, Share2 } from "lucide-react";

import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";
import { findExistingTenantId } from "@/lib/ensure-tenant";
import {
  getTenantBookLink,
  SignupApiError,
  updateTenantPublicSlug,
} from "@/lib/signup-api";
import { getSupabase } from "@/lib/supabase";

const SLUG_RE = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/;

function buildBookUrl(slug: string): string {
  if (typeof window !== "undefined") {
    return `${window.location.origin}/book/${slug}`;
  }
  return `/book/${slug}`;
}

export function BookLinkScreen() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [slug, setSlug] = useState("");
  const [draftSlug, setDraftSlug] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  const bookUrl = useMemo(() => (slug ? buildBookUrl(slug) : ""), [slug]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const supabase = getSupabase();
        if (!supabase) {
          throw new SignupApiError("Supabase is not configured");
        }
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.user || !session.access_token) {
          throw new SignupApiError("Sign in required");
        }
        const nextTenantId = await findExistingTenantId(
          supabase,
          session.user.id,
        );
        if (!nextTenantId) {
          throw new SignupApiError("No salon found for this account");
        }
        const link = await getTenantBookLink(
          nextTenantId,
          session.access_token,
        );
        if (cancelled) {
          return;
        }
        setTenantId(nextTenantId);
        setAccessToken(session.access_token);
        setSlug(link.public_slug);
        setDraftSlug(link.public_slug);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Could not load book link",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  function showFlash(message: string) {
    setFlash(message);
    window.setTimeout(() => setFlash(null), 1800);
  }

  async function handleCopy() {
    if (!bookUrl) {
      return;
    }
    try {
      await navigator.clipboard.writeText(bookUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  async function handleShare() {
    if (!bookUrl) {
      return;
    }
    if (navigator.share) {
      try {
        await navigator.share({
          title: "Book with me",
          text: "Book your next appointment",
          url: bookUrl,
        });
      } catch {
        // user cancelled
      }
      return;
    }
    void handleCopy();
  }

  async function handleSaveSlug() {
    if (!tenantId || !accessToken) {
      return;
    }
    const next = draftSlug.trim().toLowerCase();
    if (!SLUG_RE.test(next) || next.length < 2 || next.length > 32) {
      setError(
        "Use 2–32 characters: lowercase letters, numbers, and hyphens.",
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await updateTenantPublicSlug(
        tenantId,
        accessToken,
        next,
      );
      setSlug(result.public_slug);
      setDraftSlug(result.public_slug);
      setEditing(false);
      showFlash("Link updated");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update link");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="sp-screen sp-screen-book-link">
      <header className="sp-page-header">
        <h1>Book Link</h1>
        <ColorModeToggle />
      </header>

      <p className="sp-lede">
        Share your booking page. Clients pick a service and time online.
      </p>

      {loading ? (
        <p className="sp-muted">Loading your link…</p>
      ) : (
        <>
          <section className="sp-card sp-book-link-card">
            <p className="sp-card-label">Your link</p>
            {editing ? (
              <div className="sp-book-slug-edit">
                <label className="sp-book-slug-field">
                  <span className="sp-muted">/book/</span>
                  <input
                    type="text"
                    value={draftSlug}
                    onChange={(e) =>
                      setDraftSlug(e.target.value.toLowerCase())
                    }
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={32}
                  />
                </label>
                <div className="sp-book-link-actions">
                  <button
                    type="button"
                    className="sp-btn sp-btn-primary"
                    disabled={saving}
                    onClick={() => {
                      void handleSaveSlug();
                    }}
                  >
                    {saving ? "Saving…" : "Save"}
                  </button>
                  <button
                    type="button"
                    className="sp-btn sp-btn-ghost"
                    disabled={saving}
                    onClick={() => {
                      setDraftSlug(slug);
                      setEditing(false);
                      setError(null);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="sp-book-url">{bookUrl || "—"}</p>
                <div className="sp-book-link-actions">
                  <button
                    type="button"
                    className="sp-btn sp-btn-primary"
                    disabled={!bookUrl}
                    onClick={() => {
                      void handleCopy();
                    }}
                  >
                    {copied ? (
                      <>
                        <Check size={16} strokeWidth={2} aria-hidden /> Copied
                      </>
                    ) : (
                      <>
                        <Copy size={16} strokeWidth={2} aria-hidden /> Copy link
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className="sp-btn sp-btn-ghost"
                    disabled={!bookUrl}
                    onClick={() => {
                      void handleShare();
                    }}
                  >
                    <Share2 size={16} strokeWidth={2} aria-hidden /> Share
                  </button>
                </div>
                <div className="sp-book-link-secondary">
                  <button
                    type="button"
                    className="sp-text-link"
                    onClick={() => {
                      setEditing(true);
                      setError(null);
                    }}
                  >
                    Edit link
                  </button>
                  {slug ? (
                    <Link
                      href={`/book/${slug}`}
                      target="_blank"
                      className="sp-text-link sp-book-preview"
                    >
                      Preview
                      <ExternalLink size={14} strokeWidth={2} aria-hidden />
                    </Link>
                  ) : null}
                </div>
              </>
            )}
          </section>

          {error ? <p className="sp-form-error">{error}</p> : null}
          {flash ? (
            <p className="sp-muted" role="status">
              {flash}
            </p>
          ) : null}

          <section className="sp-card">
            <h2 className="sp-card-label">How clients book</h2>
            <ul className="sp-plain-list">
              <li>
                <strong>Browse &amp; Pick</strong>
                <span className="sp-muted"> — service, time, confirm</span>
              </li>
              <li>
                <strong>Chat to Book</strong>
                <span className="sp-muted"> — coming soon</span>
              </li>
            </ul>
          </section>

          <p className="sp-muted sp-book-analytics-note">
            Link analytics coming soon.
          </p>
        </>
      )}
    </div>
  );
}
