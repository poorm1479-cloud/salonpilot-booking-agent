import type { PerformanceMetrics } from "@shared/turn";

type PerformanceViewerProps = {
  performance: PerformanceMetrics | null;
};

export function PerformanceViewer({ performance }: PerformanceViewerProps) {
  return (
    <section className="border border-neutral-400 bg-neutral-50 dark:border-neutral-600 dark:bg-neutral-950">
      <header className="border-b border-neutral-400 px-3 py-2 text-xs font-semibold uppercase tracking-wide dark:border-neutral-600">
        Performance (ms)
      </header>
      <div className="space-y-1 p-3 font-mono text-sm">
        {!performance ? (
          <p className="text-neutral-500">—</p>
        ) : (
          <>
            <div>
              <span className="text-neutral-500">total_ms: </span>
              {performance.total_ms}
            </div>
            <div>
              <span className="text-neutral-500">session_load_ms: </span>
              {performance.session_load_ms}
            </div>
            <div>
              <span className="text-neutral-500">nlu_ms: </span>
              {performance.nlu_ms}
            </div>
            <div>
              <span className="text-neutral-500">nlu_provider_used: </span>
              {performance.nlu_provider_used ?? "—"}
            </div>
            <div>
              <span className="text-neutral-500">nlu_provider_timing_ms: </span>
              {performance.nlu_provider_timing_ms != null
                ? performance.nlu_provider_timing_ms
                : "—"}
            </div>
            <div>
              <span className="text-neutral-500">nlu_groq_ms: </span>
              {performance.nlu_groq_ms != null
                ? performance.nlu_groq_ms
                : "—"}
            </div>
            <div>
              <span className="text-neutral-500">decision_ms: </span>
              {performance.decision_ms}
            </div>
            <div>
              <span className="text-neutral-500">action_ms: </span>
              {performance.action_ms}
            </div>
            <div>
              <span className="text-neutral-500">persist_ms: </span>
              {performance.persist_ms}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
