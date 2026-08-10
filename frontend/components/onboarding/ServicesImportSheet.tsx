"use client";

import { useEffect, useId, useState } from "react";
import { Camera, ChevronRight, FileSpreadsheet, ImageIcon } from "lucide-react";

import "./services-import-sheet.css";

export type ServicesImportMethod = "photo" | "gallery" | "spreadsheet";

type ServicesImportSheetProps = {
  open: boolean;
  onClose: () => void;
};

const OPTIONS: Array<{
  id: ServicesImportMethod;
  title: string;
  body: string;
  icon: typeof Camera;
}> = [
  {
    id: "photo",
    title: "Take photo",
    body: "Snap your price list — AI extracts it",
    icon: Camera,
  },
  {
    id: "gallery",
    title: "Gallery",
    body: "Choose a photo of your service menu",
    icon: ImageIcon,
  },
  {
    id: "spreadsheet",
    title: "CSV / Excel",
    body: "Upload a spreadsheet of services and prices",
    icon: FileSpreadsheet,
  },
];

export function ServicesImportSheet({ open, onClose }: ServicesImportSheetProps) {
  const titleId = useId();
  const [soonFor, setSoonFor] = useState<ServicesImportMethod | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setSoonFor(null);
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div className="sis-root">
      <button
        type="button"
        className="sis-backdrop"
        aria-label="Close import options"
        onClick={onClose}
      />
      <div
        className="sis-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="sis-handle" aria-hidden />
        <header className="sis-header">
          <h2 id={titleId}>Import services</h2>
          <button type="button" className="sis-close" onClick={onClose}>
            Cancel
          </button>
        </header>

        {soonFor ? (
          <p className="sis-soon" role="status">
            {OPTIONS.find((option) => option.id === soonFor)?.title ?? "Import"}{" "}
            is coming soon.
          </p>
        ) : null}

        <div className="sis-options">
          {OPTIONS.map((option) => {
            const Icon = option.icon;
            return (
              <button
                key={option.id}
                type="button"
                className="sis-option"
                onClick={() => setSoonFor(option.id)}
              >
                <span className="sis-option-icon" aria-hidden>
                  <Icon size={18} strokeWidth={1.75} />
                </span>
                <span className="sis-option-copy">
                  <span className="sis-option-title">
                    {option.title}
                    <span className="sis-soon-badge">Soon</span>
                  </span>
                  <span className="sis-option-body">{option.body}</span>
                </span>
                <ChevronRight
                  className="sis-option-chevron"
                  size={18}
                  strokeWidth={1.75}
                  aria-hidden
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
