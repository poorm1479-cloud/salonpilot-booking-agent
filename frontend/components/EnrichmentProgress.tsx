"use client";

import { useState } from "react";

import type {
  EnrichProgressEvent,
  EnrichStage,
  OnboardingEnrichmentResult,
  SalonProfile,
} from "@/lib/http/signup";

type StageState = {
  status: "pending" | "started" | "done" | "done_with_warnings" | "skipped" | "failed";
  message: string;
  detail?: string | null;
};

type EnrichmentProgressProps = {
  busy: boolean;
  events: EnrichProgressEvent[];
  result: OnboardingEnrichmentResult | null;
  error: string | null;
};

const STAGE_ORDER: EnrichStage[] = [
  "places",
  "discovery",
  "fetch",
  "merge",
  "ai_extract",
  "done",
];

const STAGE_LABELS: Record<EnrichStage, string> = {
  places: "Google Maps",
  discovery: "Site structure",
  fetch: "Fetch pages",
  merge: "Merge text",
  ai_extract: "AI catalog",
  done: "Ready",
};

const SERVICE_PREVIEW_COUNT = 10;
const WARNING_PREVIEW_COUNT = 3;

function buildStageMap(events: EnrichProgressEvent[]): Record<EnrichStage, StageState> {
  const map: Record<EnrichStage, StageState> = {
    places: { status: "pending", message: "Waiting…" },
    discovery: { status: "pending", message: "Waiting…" },
    fetch: { status: "pending", message: "Waiting…" },
    merge: { status: "pending", message: "Waiting…" },
    ai_extract: { status: "pending", message: "Waiting…" },
    done: { status: "pending", message: "Waiting…" },
  };

  for (const event of events) {
    if (event.type !== "stage") {
      continue;
    }
    map[event.stage] = {
      status: event.status,
      message: event.message,
      detail: event.detail,
    };
  }
  return map;
}

function latestFetchLine(events: EnrichProgressEvent[]): string | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event.type === "fetch_page") {
      return event.message ?? `Page ${event.index}/${event.total}`;
    }
  }
  return null;
}

function statusMark(status: StageState["status"]): string {
  switch (status) {
    case "done":
      return "✓";
    case "done_with_warnings":
      return "!";
    case "started":
      return "…";
    case "skipped":
      return "–";
    case "failed":
      return "!";
    default:
      return "·";
  }
}

function formatService(service: SalonProfile["services"][number]): string {
  const labelBits = [
    service.category ? `${service.category}: ${service.name}` : service.name,
  ];
  if (service.service_type && service.service_type !== "core") {
    labelBits[0] = `${labelBits[0]} [${service.service_type}]`;
  }
  const bits = [...labelBits];
  if (service.requires_consultation && service.price_min == null) {
    bits.push("consultation required");
  } else if (service.price_min != null || service.price_max != null) {
    if (
      service.price_min != null &&
      service.price_max != null &&
      service.price_min !== service.price_max
    ) {
      bits.push(`$${service.price_min}–$${service.price_max}`);
    } else if (service.price_min != null) {
      bits.push(
        service.requires_consultation
          ? `from $${service.price_min} (consultation)`
          : `from $${service.price_min}`,
      );
    } else if (service.price_max != null) {
      bits.push(`up to $${service.price_max}`);
    }
  }
  if (service.duration_min != null) {
    bits.push(`${service.duration_min} min`);
  }
  if (service.included_items && service.included_items.length > 0) {
    bits.push(`includes: ${service.included_items.join(", ")}`);
  }
  return bits.join(" · ");
}

export function EnrichmentProgress({
  busy,
  events,
  result,
  error,
}: EnrichmentProgressProps) {
  const [showAllServices, setShowAllServices] = useState(false);
  const [showAllWarnings, setShowAllWarnings] = useState(false);

  const stages = buildStageMap(events);
  const fetchLine = latestFetchLine(events);
  const profile = result?.salon_profile ?? null;
  const warnings = result?.warnings ?? [];
  const services = profile?.services ?? [];

  const visibleWarnings = showAllWarnings
    ? warnings
    : warnings.slice(0, WARNING_PREVIEW_COUNT);
  const visibleServices = showAllServices
    ? services
    : services.slice(0, SERVICE_PREVIEW_COUNT);
  const hiddenWarningCount = Math.max(0, warnings.length - WARNING_PREVIEW_COUNT);
  const hiddenServiceCount = Math.max(0, services.length - SERVICE_PREVIEW_COUNT);

  if (!busy && !result && !error && events.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3 rounded border border-neutral-200 bg-neutral-50 p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium text-neutral-800">
          {busy ? "Gathering salon details…" : "Salon details ready"}
        </p>
        {busy ? (
          <span className="h-2 w-2 animate-pulse rounded-full bg-neutral-800" />
        ) : null}
      </div>

      <ol className="space-y-1.5">
        {STAGE_ORDER.map((stage) => {
          const state = stages[stage];
          return (
            <li key={stage} className="flex items-start gap-2 text-xs text-neutral-700">
              <span className="mt-0.5 w-3 font-mono text-neutral-500">
                {statusMark(state.status)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="font-medium">{STAGE_LABELS[stage]}</span>
                <span className="text-neutral-500"> — {state.message}</span>
                {stage === "fetch" && fetchLine ? (
                  <span className="mt-0.5 block text-neutral-500">{fetchLine}</span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ol>

      {error ? <p className="text-xs text-amber-800">{error}</p> : null}
      {warnings.length > 0 ? (
        <div className="space-y-1">
          <ul className="space-y-1 text-xs text-amber-800">
            {visibleWarnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
          {hiddenWarningCount > 0 ? (
            <button
              className="text-xs font-medium text-neutral-700 underline"
              onClick={() => setShowAllWarnings((value) => !value)}
              type="button"
            >
              {showAllWarnings
                ? "Show less"
                : `More (${hiddenWarningCount} more)`}
            </button>
          ) : null}
        </div>
      ) : null}

      {profile ? (
        <div className="space-y-2 border-t border-neutral-200 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
              Service catalog draft
            </p>
            {profile.confidence === "low" ? (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-900">
                AI estimate — please review
              </span>
            ) : null}
            {profile.provider_used ? (
              <span className="font-mono text-[11px] text-neutral-500">
                via {profile.provider_used}
              </span>
            ) : null}
          </div>
          {profile.description ? (
            <p className="text-sm text-neutral-800">{profile.description}</p>
          ) : null}
          {services.length > 0 ? (
            <div className="space-y-1">
              <ul className="max-h-64 space-y-1 overflow-y-auto text-xs text-neutral-700">
                {visibleServices.map((service) => (
                  <li
                    key={`${service.category ?? ""}-${service.name}-${service.price_min ?? ""}`}
                  >
                    {formatService(service)}
                  </li>
                ))}
              </ul>
              {hiddenServiceCount > 0 ? (
                <button
                  className="text-xs font-medium text-neutral-700 underline"
                  onClick={() => setShowAllServices((value) => !value)}
                  type="button"
                >
                  {showAllServices
                    ? "Show less"
                    : `More (${hiddenServiceCount} more)`}
                </button>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-neutral-500">No services extracted yet.</p>
          )}
          {profile.amenities && profile.amenities.length > 0 ? (
            <p className="text-xs text-neutral-600">
              Amenities: {profile.amenities.join(", ")}
            </p>
          ) : null}
          {result?.website_url ? (
            <p className="truncate font-mono text-[11px] text-neutral-500">
              {result.website_url}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
