"use client";

import {
  Camera,
  ChevronRight,
  FileSpreadsheet,
  Globe,
  Pencil,
} from "lucide-react";

export type ServiceSetupMethod = "website" | "photo" | "csv" | "manual";

type ServicesSetupHubProps = {
  busy: boolean;
  onSelect: (method: ServiceSetupMethod) => void;
};

const OPTIONS: Array<{
  id: ServiceSetupMethod;
  title: string;
  body: string;
  icon: typeof Globe;
  enabled: boolean;
}> = [
  {
    id: "website",
    title: "Import from my website",
    body: "Paste your URL — draft only, you confirm",
    icon: Globe,
    enabled: true,
  },
  {
    id: "photo",
    title: "Snap your price list",
    body: "Photo of paper or card — AI extracts it",
    icon: Camera,
    enabled: false,
  },
  {
    id: "csv",
    title: "Upload CSV / Excel",
    body: "Import a spreadsheet of services and prices",
    icon: FileSpreadsheet,
    enabled: false,
  },
  {
    id: "manual",
    title: "Type it myself",
    body: "Enter services and prices directly",
    icon: Pencil,
    enabled: true,
  },
];

export function ServicesSetupHub({ busy, onSelect }: ServicesSetupHubProps) {
  return (
    <div className="auth-form">
      <header className="auth-form-header">
        <h2 className="auth-title">Set up your services</h2>
        <div className="auth-subtitle">
          Clients can’t book until you add at least one service. Pick how you’d
          like to add them.
        </div>
      </header>

      <div className="onboarding-choice-list">
        {OPTIONS.map((option) => {
          const Icon = option.icon;
          const disabled = busy || !option.enabled;
          return (
            <button
              key={option.id}
              type="button"
              className={
                option.enabled
                  ? "onboarding-service-option"
                  : "onboarding-service-option is-disabled"
              }
              disabled={disabled}
              onClick={() => onSelect(option.id)}
            >
              <span className="onboarding-service-icon" aria-hidden>
                <Icon size={18} strokeWidth={1.75} />
              </span>
              <span className="onboarding-service-copy">
                <span className="onboarding-choice-title">
                  {option.title}
                  {!option.enabled ? (
                    <span className="onboarding-soon">Soon</span>
                  ) : null}
                </span>
                <span className="onboarding-choice-body">{option.body}</span>
              </span>
              <ChevronRight
                className="onboarding-service-chevron"
                size={18}
                strokeWidth={1.75}
                aria-hidden
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
