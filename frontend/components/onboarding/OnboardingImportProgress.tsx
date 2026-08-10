"use client";

import { Check } from "lucide-react";
import { useMemo } from "react";

import type {
  EnrichProgressEvent,
  EnrichStage,
  OnboardingEnrichmentResult,
} from "@/lib/signup-api";

type OnboardingImportProgressProps = {
  busy: boolean;
  events: EnrichProgressEvent[];
  preparing?: boolean;
  result?: OnboardingEnrichmentResult | null;
};

type ChecklistItem = {
  id: string;
  label: string;
  status: "pending" | "active" | "done";
};

const STAGE_ORDER: EnrichStage[] = [
  "places",
  "discovery",
  "fetch",
  "merge",
  "ai_extract",
  "done",
];

function completedStageCount(events: EnrichProgressEvent[]): number {
  const done = new Set<EnrichStage>();
  for (const event of events) {
    if (event.type !== "stage") {
      continue;
    }
    if (
      event.status === "done" ||
      event.status === "done_with_warnings" ||
      event.status === "skipped"
    ) {
      done.add(event.stage);
    }
  }
  return STAGE_ORDER.filter((stage) => done.has(stage)).length;
}

function buildChecklist(
  events: EnrichProgressEvent[],
  preparing: boolean,
  busy: boolean,
  result: OnboardingEnrichmentResult | null | undefined,
): ChecklistItem[] {
  const doneCount = completedStageCount(events);

  const name = result?.places_details?.name?.trim() || null;
  const phone = result?.places_details?.phone?.trim() || null;
  const location = result?.places_details?.formatted_address?.trim() || null;
  const hoursFound = Boolean(
    result?.places_details?.weekday_text?.length ||
      (result?.salon_profile?.business_hours &&
        Object.keys(result.salon_profile.business_hours).length > 0),
  );
  const serviceCount = result?.service_catalog?.items?.length ?? 0;

  const pendingLabels = [
    "Looking up studio name…",
    "Looking up phone number…",
    "Finding location…",
    "Checking business hours…",
    "Checking services…",
  ];

  const doneLabels = [
    name ? "Studio name found" : "Studio name checked",
    phone ? "Phone number found" : "Phone number checked",
    location
      ? `Location: ${location.split(",").slice(-2).join(",").trim() || location}`
      : "Location checked",
    hoursFound ? "Business hours found" : "Business hours checked",
    serviceCount > 0
      ? `${serviceCount} services found`
      : "Services checked",
  ];

  return pendingLabels.map((pendingLabel, index) => {
    let status: ChecklistItem["status"] = "pending";
    if (result) {
      status = "done";
    } else if (preparing && index === 0 && busy) {
      status = "active";
    } else if (doneCount > index) {
      status = "done";
    } else if (busy && doneCount === index) {
      status = "active";
    }

    return {
      id: `check-${index}`,
      label: status === "done" ? doneLabels[index]! : pendingLabel,
      status,
    };
  });
}

export function OnboardingImportProgress({
  busy,
  events,
  preparing = false,
  result = null,
}: OnboardingImportProgressProps) {
  const items = useMemo(
    () => buildChecklist(events, preparing, busy, result),
    [busy, events, preparing, result],
  );

  if (!busy && events.length === 0 && !result) {
    return null;
  }

  return (
    <div className="onboarding-import-progress" aria-live="polite">
      {busy ? (
        <div className="onboarding-import-progress-spinner" aria-hidden />
      ) : null}
      <p className="onboarding-import-progress-title">
        {preparing
          ? "Preparing…"
          : busy
            ? "Importing…"
            : "Import finished"}
      </p>
      <ol className="onboarding-import-checklist">
        {items.map((item) => (
          <li
            key={item.id}
            className={["onboarding-import-check", `is-${item.status}`].join(
              " ",
            )}
          >
            <span className="onboarding-import-check-mark" aria-hidden>
              {item.status === "done" ? (
                <Check size={13} strokeWidth={3} />
              ) : null}
            </span>
            <span className="onboarding-import-check-label">{item.label}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
