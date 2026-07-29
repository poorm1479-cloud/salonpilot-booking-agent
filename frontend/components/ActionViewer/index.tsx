import type { ActionSummary } from "@shared/action";

type ActionViewerProps = {
  action: ActionSummary | null;
};

export function ActionViewer({ action }: ActionViewerProps) {
  return (
    <section className="border border-neutral-400 bg-neutral-50 dark:border-neutral-600 dark:bg-neutral-950">
      <header className="border-b border-neutral-400 px-3 py-2 text-xs font-semibold uppercase tracking-wide dark:border-neutral-600">
        Action
      </header>
      <div className="space-y-2 p-3 font-mono text-sm">
        {!action ? (
          <p className="text-neutral-500">No action executed.</p>
        ) : (
          <>
            <div>
              <span className="text-neutral-500">command_type: </span>
              {action.command_type}
            </div>
            <div>
              <span className="text-neutral-500">success: </span>
              {String(action.success)}
            </div>
            <div>
              <span className="text-neutral-500">result_summary: </span>
              <pre className="mt-1 max-h-32 overflow-auto rounded border border-neutral-300 bg-white p-2 text-xs dark:border-neutral-700 dark:bg-neutral-900">
                {JSON.stringify(action.result_summary, null, 2)}
              </pre>
            </div>
            <div>
              <span className="text-neutral-500">error: </span>
              {action.error ?? "—"}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
