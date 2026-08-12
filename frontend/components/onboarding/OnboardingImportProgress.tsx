"use client";

import { useMemo } from "react";

import type {
  EnrichProgressEvent,
  EnrichStage,
  OnboardingEnrichmentResult,
} from "@/lib/http/signup";

type OnboardingImportProgressProps = {
  busy: boolean;
  events: EnrichProgressEvent[];
  preparing?: boolean;
  result?: OnboardingEnrichmentResult | null;
};

const LOADING_STEPS = [
  { id: "connect", label: "Connecting to website" },
  { id: "read", label: "Reading business info" },
  { id: "services", label: "Detecting services" },
  { id: "profile", label: "Setting up your profile" },
] as const;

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

function latestAiChunkProgress(
  events: EnrichProgressEvent[],
): { current: number; total: number } | null {
  let latest: { current: number; total: number } | null = null;
  for (const event of events) {
    if (event.type !== "stage" || event.stage !== "ai_extract") {
      continue;
    }
    if (typeof event.total !== "number" || event.total <= 0) {
      continue;
    }
    const current =
      typeof event.current === "number" && event.current >= 0
        ? event.current
        : 0;
    latest = {
      current: Math.min(current, event.total),
      total: event.total,
    };
  }
  return latest;
}

function stepStatuses(
  events: EnrichProgressEvent[],
  preparing: boolean,
  busy: boolean,
  result: OnboardingEnrichmentResult | null | undefined,
): Array<"pending" | "active" | "done"> {
  const doneCount = completedStageCount(events);
  // Map 6 enrich stages into 4 UI steps.
  const mappedDone = Math.min(
    LOADING_STEPS.length,
    Math.floor((doneCount / STAGE_ORDER.length) * LOADING_STEPS.length),
  );

  return LOADING_STEPS.map((_, index) => {
    if (result) {
      return "done";
    }
    if (preparing && index === 0 && busy) {
      return "active";
    }
    if (mappedDone > index) {
      return "done";
    }
    if (busy && mappedDone === index) {
      return "active";
    }
    return "pending";
  });
}

function serviceStepLabel(
  baseLabel: string,
  chunkProgress: { current: number; total: number } | null,
  status: "pending" | "active" | "done",
): string {
  if (!chunkProgress || status === "pending") {
    return baseLabel;
  }
  const current =
    status === "done" ? chunkProgress.total : chunkProgress.current;
  return `${baseLabel} (${current}/${chunkProgress.total})`;
}

export function OnboardingImportProgress({
  busy,
  events,
  preparing = false,
  result = null,
}: OnboardingImportProgressProps) {
  const statuses = useMemo(
    () => stepStatuses(events, preparing, busy, result),
    [busy, events, preparing, result],
  );
  const chunkProgress = useMemo(
    () => latestAiChunkProgress(events),
    [events],
  );

  return (
    <div className="ob-screen">
      <div className="ob-loading-area" aria-live="polite">
        {busy ? <div className="ob-spinner" aria-hidden /> : null}
        <div className="ob-loading-text">
          {preparing
            ? "Preparing…"
            : busy
              ? "Importing your info..."
              : "Import finished"}
        </div>
        <div className="ob-loading-sub">This usually takes a few seconds</div>

        <div className="ob-loading-steps">
          {LOADING_STEPS.map((step, index) => {
            const status = statuses[index] ?? "pending";
            const label =
              step.id === "services"
                ? serviceStepLabel(step.label, chunkProgress, status)
                : step.label;
            return (
              <div
                key={step.id}
                className={
                  status === "done"
                    ? "ob-loading-step is-done"
                    : status === "active"
                      ? "ob-loading-step is-active"
                      : "ob-loading-step"
                }
              >
                <div className="ob-loading-step-icon">
                  {status === "done" ? "✓" : index + 1}
                </div>
                <span>{label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
