"use client";

import { useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";

import { DEMO_BOOK_LINK } from "@/components/dashboard/mock/demo-data";
import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";

export function BookLinkScreen() {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(DEMO_BOOK_LINK.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  async function handleShare() {
    if (navigator.share) {
      try {
        await navigator.share({
          title: "Book with me",
          text: "Book your next appointment",
          url: DEMO_BOOK_LINK.url,
        });
      } catch {
        // user cancelled
      }
      return;
    }
    void handleCopy();
  }

  return (
    <div className="sp-screen sp-screen-book-link">
      <header className="sp-page-header">
        <h1>Book Link</h1>
        <ColorModeToggle />
      </header>

      <p className="sp-lede">
        Share your booking page. Clients can book with the form or AI chat.
      </p>

      <section className="sp-card sp-book-link-card">
        <p className="sp-card-label">Your link</p>
        <p className="sp-book-url">{DEMO_BOOK_LINK.url}</p>
        <div className="sp-book-link-actions">
          <button
            type="button"
            className="sp-btn sp-btn-primary"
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
            onClick={() => {
              void handleShare();
            }}
          >
            <Share2 size={16} strokeWidth={2} aria-hidden /> Share
          </button>
        </div>
      </section>

      <section className="sp-stats-row" aria-label="This month">
        <div>
          <strong>{DEMO_BOOK_LINK.visits}</strong>
          <span>Link visits</span>
        </div>
        <div>
          <strong>{DEMO_BOOK_LINK.bookings}</strong>
          <span>Online bookings</span>
        </div>
        <div>
          <strong>{DEMO_BOOK_LINK.conversionPct}%</strong>
          <span>Conversion</span>
        </div>
      </section>

      <section className="sp-card">
        <h2 className="sp-card-label">Client paths</h2>
        <ul className="sp-plain-list">
          <li>
            <strong>Chat to Book</strong>
            <span className="sp-muted"> — natural language AI booking</span>
          </li>
          <li>
            <strong>Browse &amp; Pick</strong>
            <span className="sp-muted"> — classic form flow</span>
          </li>
        </ul>
      </section>
    </div>
  );
}
