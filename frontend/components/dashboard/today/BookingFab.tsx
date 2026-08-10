"use client";

import { Plus } from "lucide-react";

type BookingFabProps = {
  onClick: () => void;
  ariaLabel?: string;
};

export function BookingFab({
  onClick,
  ariaLabel = "Quick book",
}: BookingFabProps) {
  return (
    <button
      type="button"
      className="sp-fab"
      aria-label={ariaLabel}
      onClick={onClick}
    >
      <Plus size={26} strokeWidth={2.25} aria-hidden />
    </button>
  );
}
