import type { DecisionSummary } from "@shared/decision";

type DecisionViewerProps = {
  decision: DecisionSummary | null;
};

export function DecisionViewer({ decision }: DecisionViewerProps) {
  return (
    <section className="border border-neutral-400 bg-neutral-50 dark:border-neutral-600 dark:bg-neutral-950">
      <header className="border-b border-neutral-400 px-3 py-2 text-xs font-semibold uppercase tracking-wide dark:border-neutral-600">
        Decision
      </header>
      <div className="space-y-2 p-3 font-mono text-sm">
        {!decision ? (
          <p className="text-neutral-500">—</p>
        ) : (
          <>
            <div>
              <span className="text-neutral-500">decision_type: </span>
              {decision.decision_type}
            </div>
            <div>
              <span className="text-neutral-500">reason: </span>
              {decision.reason}
            </div>
            <div>
              <span className="text-neutral-500">action_command: </span>
              <pre className="mt-1 overflow-auto rounded border border-neutral-300 bg-white p-2 text-xs dark:border-neutral-700 dark:bg-neutral-900">
                {JSON.stringify(decision.action_command, null, 2)}
              </pre>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
