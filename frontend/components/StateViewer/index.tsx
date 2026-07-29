import type { StateSnapshot } from "@shared/state";

type StateViewerProps = {
  state: StateSnapshot | null;
};

export function StateViewer({ state }: StateViewerProps) {
  return (
    <section className="border border-neutral-400 bg-neutral-50 dark:border-neutral-600 dark:bg-neutral-950">
      <header className="border-b border-neutral-400 px-3 py-2 text-xs font-semibold uppercase tracking-wide dark:border-neutral-600">
        State
      </header>
      <div className="p-3">
        {!state ? (
          <p className="font-mono text-sm text-neutral-500">—</p>
        ) : (
          <pre className="max-h-64 overflow-auto rounded border border-neutral-300 bg-white p-2 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900">
            {JSON.stringify(state, null, 2)}
          </pre>
        )}
      </div>
    </section>
  );
}
