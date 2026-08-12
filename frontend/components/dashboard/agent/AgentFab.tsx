"use client";

import { Sparkles } from "lucide-react";

import "./agent-fab.css";

type AgentFabProps = {
  onClick: () => void;
  hidden?: boolean;
};

export function AgentFab({ onClick, hidden = false }: AgentFabProps) {
  if (hidden) {
    return null;
  }

  return (
    <button
      type="button"
      className="sp-agent-fab"
      aria-label="Open AI Assistant"
      onClick={onClick}
    >
      <Sparkles size={24} strokeWidth={2} aria-hidden />
    </button>
  );
}
