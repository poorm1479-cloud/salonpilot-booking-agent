export type ConversationHistoryItem = {
  userText: string;
  assistantText: string;
};

type ConversationViewerProps = {
  history: ConversationHistoryItem[];
};

export function ConversationViewer({ history }: ConversationViewerProps) {
  return (
    <section className="flex h-full min-h-0 flex-col border border-neutral-400 bg-neutral-50 dark:border-neutral-600 dark:bg-neutral-950">
      <header className="border-b border-neutral-400 px-3 py-2 text-xs font-semibold uppercase tracking-wide dark:border-neutral-600">
        Conversation
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3 font-mono text-sm">
        {history.length === 0 ? (
          <p className="text-neutral-500">No messages yet.</p>
        ) : (
          <ul className="space-y-4">
            {history.map((entry, index) => (
              <li key={`${index}-${entry.userText.slice(0, 24)}`}>
                <div className="mb-1 text-xs text-neutral-500">user</div>
                <div className="whitespace-pre-wrap rounded border border-neutral-300 bg-white p-2 dark:border-neutral-700 dark:bg-neutral-900">
                  {entry.userText}
                </div>
                <div className="mb-1 mt-2 text-xs text-neutral-500">
                  assistant
                </div>
                <div className="whitespace-pre-wrap rounded border border-neutral-300 bg-white p-2 dark:border-neutral-700 dark:bg-neutral-900">
                  {entry.assistantText}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
