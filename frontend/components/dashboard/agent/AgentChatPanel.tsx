"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Cake,
  Ghost,
  MessageCircle,
  Send,
  Sparkles,
  Star,
  X,
} from "lucide-react";

import "./agent-chat.css";

type ChatRole = "assistant" | "user";

type ChatMessage = {
  id: string;
  role: ChatRole;
  text: string;
};

type QuickChip = {
  id: string;
  label: string;
  prompt: string;
  icon: ReactNode;
};

const WELCOME_TEXT =
  "Hi! I can help you find clients, summarize history, or draft messages. Who or what are you looking for?";

const MOCK_REPLIES = [
  "I'm looking into that for you…",
  "Got it — here's a mock preview of what I'd surface once this is connected to your client data.",
  "Noted. In the full version I'd pull matching clients and draft a follow-up for you.",
];

const QUICK_CHIPS: QuickChip[] = [
  {
    id: "inactive",
    label: "Inactive clients",
    prompt: "Show me inactive clients",
    icon: <Ghost size={14} strokeWidth={2} aria-hidden />,
  },
  {
    id: "vip",
    label: "VIP list",
    prompt: "Show my VIP list",
    icon: <Star size={14} strokeWidth={2} aria-hidden />,
  },
  {
    id: "birthdays",
    label: "Upcoming birthdays",
    prompt: "Who has upcoming birthdays?",
    icon: <Cake size={14} strokeWidth={2} aria-hidden />,
  },
  {
    id: "winback",
    label: "Win-back ideas",
    prompt: "Suggest win-back messages for lapsed clients",
    icon: <MessageCircle size={14} strokeWidth={2} aria-hidden />,
  },
];

function mockReplyFor(prompt: string): string {
  const lower = prompt.toLowerCase();
  if (lower.includes("inactive")) {
    return "Mock: I'd list clients with no visits in 60+ days and suggest a soft check-in message.";
  }
  if (lower.includes("vip")) {
    return "Mock: I'd surface your highest-value or most frequent clients here.";
  }
  if (lower.includes("birthday")) {
    return "Mock: I'd show clients with birthdays in the next 30 days and draft a quick hello.";
  }
  if (lower.includes("win-back") || lower.includes("win back")) {
    return "Mock: I'd draft a few win-back message options tailored to each client's last visit.";
  }
  return MOCK_REPLIES[Math.floor(Math.random() * MOCK_REPLIES.length)]!;
}

type AgentChatPanelProps = {
  open: boolean;
  onClose: () => void;
};

export function AgentChatPanel({ open, onClose }: AgentChatPanelProps) {
  const titleId = useId();
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    { id: "welcome", role: "assistant", text: WELCOME_TEXT },
  ]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const replyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 40);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (open) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, sending, open]);

  useEffect(() => {
    return () => {
      if (replyTimerRef.current) {
        clearTimeout(replyTimerRef.current);
      }
    };
  }, []);

  function sendText(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) {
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

    if (replyTimerRef.current) {
      clearTimeout(replyTimerRef.current);
    }
    replyTimerRef.current = setTimeout(() => {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: mockReplyFor(trimmed),
        },
      ]);
      setSending(false);
      replyTimerRef.current = null;
    }, 500);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    sendText(draft);
  }

  if (!open) {
    return null;
  }

  return (
    <div
      className="sp-agent-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      role="presentation"
    >
      <div
        className="sp-agent-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sp-agent-header">
          <div className="sp-agent-avatar" aria-hidden="true">
            <Sparkles size={16} strokeWidth={2.2} />
          </div>
          <div className="sp-agent-header-copy">
            <div className="sp-agent-header-title" id={titleId}>
              AI Assistant
            </div>
            <div className="sp-agent-header-sub">
              <span className="sp-agent-online-dot" aria-hidden="true" />
              Online
            </div>
          </div>
          <button
            type="button"
            className="sp-agent-close"
            onClick={onClose}
            aria-label="Close AI Assistant"
          >
            <X size={18} strokeWidth={2} aria-hidden />
          </button>
        </div>

        <div className="sp-agent-messages" role="log" aria-live="polite">
          {messages.map((message) => (
            <div
              key={message.id}
              className={
                message.role === "user"
                  ? "sp-agent-msg sp-agent-msg-user"
                  : "sp-agent-msg sp-agent-msg-bot"
              }
            >
              {message.role === "assistant" ? (
                <div className="sp-agent-msg-avatar" aria-hidden="true">
                  <Sparkles size={12} strokeWidth={2.2} />
                </div>
              ) : null}
              <div className="sp-agent-msg-bubble">{message.text}</div>
            </div>
          ))}
          {sending ? (
            <div className="sp-agent-msg sp-agent-msg-bot">
              <div className="sp-agent-msg-avatar" aria-hidden="true">
                <Sparkles size={12} strokeWidth={2.2} />
              </div>
              <div className="sp-agent-typing" aria-label="Thinking">
                <span />
                <span />
                <span />
              </div>
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>

        <div className="sp-agent-chips">
          {QUICK_CHIPS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className="sp-agent-chip"
              disabled={sending}
              onClick={() => sendText(chip.prompt)}
            >
              <span className="sp-agent-chip-icon">{chip.icon}</span>
              {chip.label}
            </button>
          ))}
        </div>

        <form className="sp-agent-input-row" onSubmit={handleSubmit}>
          <input
            ref={inputRef}
            className="sp-agent-input"
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Ask anything..."
            aria-label="Message"
            autoComplete="off"
            disabled={sending}
          />
          <button
            type="submit"
            className="sp-agent-send"
            disabled={sending || !draft.trim()}
            aria-label="Send"
          >
            <Send size={18} strokeWidth={2.2} aria-hidden />
          </button>
        </form>
      </div>
    </div>
  );
}
