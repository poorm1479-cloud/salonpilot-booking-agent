"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";

import { ActionViewer } from "@/components/ActionViewer";
import {
  ConversationHistoryItem,
  ConversationViewer,
} from "@/components/ConversationViewer";
import { DecisionViewer } from "@/components/DecisionViewer";
import { IntentViewer } from "@/components/IntentViewer";
import { PerformanceViewer } from "@/components/PerformanceViewer";
import { StateViewer } from "@/components/StateViewer";
import { createSession, DebugApiError, sendDebugTurn } from "@/lib/http/debug";
import { getSupabase } from "@/lib/supabase/client";
import {
  clearStoredTenantId,
  getStoredTenantId,
  setStoredTenantId,
} from "@/lib/tenant-storage";
import type { TurnResult } from "@shared/turn";

export default function DebugPage() {
  const supabase = getSupabase();

  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(() => !supabase);

  const [tenantId, setTenantId] = useState<string | null>(() =>
    getStoredTenantId(),
  );
  const [tenantInput, setTenantInput] = useState(
    () => getStoredTenantId() ?? "",
  );
  const [showTenantForm, setShowTenantForm] = useState(
    () => !getStoredTenantId(),
  );

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionTenantId, setSessionTenantId] = useState(tenantId);
  if (tenantId !== sessionTenantId) {
    setSessionTenantId(tenantId);
    if (!tenantId) {
      setSessionId(null);
    }
  }
  const [inputText, setInputText] = useState("");
  const [latestTurn, setLatestTurn] = useState<TurnResult | null>(null);
  const [conversationHistory, setConversationHistory] = useState<
    ConversationHistoryItem[]
  >([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [isBootstrapping, setIsBootstrapping] = useState(false);

  const accessToken = session?.access_token ?? null;
  const isAuthenticated = Boolean(accessToken);

  useEffect(() => {
    if (!supabase) {
      return;
    }
    void supabase.auth.getSession().then(({ data }) => {
      setSession((prev) =>
        prev?.access_token === data.session?.access_token ? prev : data.session,
      );
      setAuthReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession((prev) =>
        prev?.access_token === next?.access_token ? prev : next,
      );
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, [supabase]);

  const bootstrapSession = useCallback(
    async (activeTenantId: string, token: string) => {
      setIsBootstrapping(true);
      setErrorMessage(null);
      try {
        const created = await createSession(activeTenantId, token);
        setSessionId(created.session_id);
      } catch (error) {
        const message =
          error instanceof DebugApiError
            ? error.message
            : error instanceof Error
              ? error.message
              : "Unexpected error";
        setErrorMessage(message);
        setSessionId(null);
      } finally {
        setIsBootstrapping(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!tenantId || !accessToken) {
      return;
    }
    const activeTenantId = tenantId;
    const token = accessToken;
    let cancelled = false;

    async function run() {
      setIsBootstrapping(true);
      setErrorMessage(null);
      try {
        const created = await createSession(activeTenantId, token);
        if (!cancelled) {
          setSessionId(created.session_id);
        }
      } catch (error) {
        if (!cancelled) {
          const message =
            error instanceof DebugApiError
              ? error.message
              : error instanceof Error
                ? error.message
                : "Unexpected error";
          setErrorMessage(message);
          setSessionId(null);
        }
      } finally {
        if (!cancelled) {
          setIsBootstrapping(false);
        }
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [tenantId, accessToken]);

  function handleApplyTenant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = tenantInput.trim();
    if (!trimmed) {
      setErrorMessage("Enter a tenant_id (UUID from /signup-console or Supabase).");
      return;
    }
    setErrorMessage(null);
    setStoredTenantId(trimmed);
    setTenantId(trimmed);
    setShowTenantForm(false);
    setLatestTurn(null);
    setConversationHistory([]);
    setInputText("");
  }

  function handleSwitchTenant() {
    clearStoredTenantId();
    setTenantId(null);
    setTenantInput("");
    setShowTenantForm(true);
    setSessionId(null);
    setLatestTurn(null);
    setConversationHistory([]);
    setInputText("");
    setErrorMessage(null);
    setIsBootstrapping(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed) {
      setErrorMessage("Message cannot be empty.");
      return;
    }
    if (!sessionId) {
      setErrorMessage("Session is not ready yet.");
      return;
    }
    if (!accessToken) {
      setErrorMessage("Sign in required.");
      return;
    }

    setIsSending(true);
    setErrorMessage(null);

    try {
      const result = await sendDebugTurn(
        {
          session_id: sessionId,
          text: trimmed,
        },
        accessToken,
      );
      setLatestTurn(result);
      setConversationHistory((prev) => [
        ...prev,
        {
          userText: result.user_input.raw_text,
          assistantText: result.message.text,
        },
      ]);
      setInputText("");
    } catch (error) {
      const message =
        error instanceof DebugApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : "Unexpected error";
      setErrorMessage(message);
    } finally {
      setIsSending(false);
    }
  }

  async function handleNewSession() {
    if (!tenantId) {
      setErrorMessage("Set a tenant_id before starting a session.");
      return;
    }
    if (!accessToken) {
      setErrorMessage("Sign in required.");
      return;
    }
    setLatestTurn(null);
    setConversationHistory([]);
    setInputText("");
    setErrorMessage(null);
    await bootstrapSession(tenantId, accessToken);
  }

  const tenantFormVisible = showTenantForm || !tenantId;
  const debugDisabled = !authReady || !isAuthenticated;

  if (!authReady) {
    return (
      <div className="flex min-h-full flex-col bg-neutral-100 text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100">
        <header className="border-b border-neutral-400 bg-white px-4 py-3 dark:border-neutral-600 dark:bg-neutral-950">
          <h1 className="text-lg font-semibold">Salon AI — Debug Console</h1>
        </header>
        <p className="px-4 py-6 text-sm text-neutral-600 dark:text-neutral-400">
          Checking sign-in status…
        </p>
      </div>
    );
  }

  if (!supabase || !isAuthenticated) {
    return (
      <div className="flex min-h-full flex-col bg-neutral-100 text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100">
        <header className="border-b border-neutral-400 bg-white px-4 py-3 dark:border-neutral-600 dark:bg-neutral-950">
          <h1 className="text-lg font-semibold">Salon AI — Debug Console</h1>
        </header>
        <div className="px-4 py-6">
          <p className="text-sm text-neutral-700 dark:text-neutral-300">
            Please sign in on the /auth/login page to use the debug console.
          </p>
          <Link
            className="mt-4 inline-block rounded border border-neutral-500 bg-neutral-800 px-4 py-2 text-sm font-medium text-white"
            href="/auth/login"
          >
            Go to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col bg-neutral-100 text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100">
      <header className="border-b border-neutral-400 bg-white px-4 py-3 dark:border-neutral-600 dark:bg-neutral-950">
        <h1 className="text-lg font-semibold">Salon AI — Debug Console</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          POST /debug/turn · developer inspection only
        </p>
        <p className="mt-1 font-mono text-xs">
          Signed in as {session?.user.email}
        </p>
      </header>

      <div className="border-b border-neutral-400 bg-white px-4 py-3 dark:border-neutral-600 dark:bg-neutral-950">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          {tenantFormVisible ? (
            <form
              className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-end"
              onSubmit={handleApplyTenant}
            >
              <label className="flex min-w-[240px] flex-1 flex-col gap-1 text-xs uppercase tracking-wide text-neutral-500">
                tenant_id
                <input
                  className="rounded border border-neutral-400 bg-neutral-50 px-3 py-2 font-mono text-sm normal-case text-neutral-900 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100"
                  disabled={debugDisabled}
                  onChange={(event) => setTenantInput(event.target.value)}
                  placeholder="Paste tenant UUID…"
                  type="text"
                  value={tenantInput}
                />
              </label>
              <button
                className="rounded border border-neutral-500 bg-neutral-800 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                disabled={debugDisabled}
                type="submit"
              >
                Use tenant
              </button>
            </form>
          ) : (
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
              <span>
                <span className="text-neutral-500">tenant_id: </span>
                {tenantId}
              </span>
              <button
                className="rounded border border-neutral-400 px-3 py-1.5 text-xs normal-case dark:border-neutral-600"
                disabled={debugDisabled}
                onClick={handleSwitchTenant}
                type="button"
              >
                Switch tenant
              </button>
            </div>
          )}
        </div>

        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={handleSubmit}
        >
          <label className="flex flex-1 flex-col gap-1 text-xs uppercase tracking-wide text-neutral-500">
            User message
            <input
              className="rounded border border-neutral-400 bg-neutral-50 px-3 py-2 font-mono text-sm normal-case text-neutral-900 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100"
              disabled={debugDisabled || isSending || isBootstrapping || !sessionId}
              onChange={(event) => setInputText(event.target.value)}
              placeholder="Type a test utterance…"
              type="text"
              value={inputText}
            />
          </label>
          <button
            className="rounded border border-neutral-500 bg-neutral-800 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:border-neutral-400"
            disabled={debugDisabled || isSending || isBootstrapping || !sessionId}
            type="submit"
          >
            {isSending ? "Sending…" : "Send turn"}
          </button>
          <button
            className="rounded border border-neutral-400 px-4 py-2 text-sm dark:border-neutral-600"
            disabled={debugDisabled || isSending || isBootstrapping || !tenantId}
            onClick={() => void handleNewSession()}
            type="button"
          >
            New session
          </button>
        </form>

        <div className="mt-2 flex flex-wrap gap-4 font-mono text-xs">
          <span>
            <span className="text-neutral-500">session_id: </span>
            {!tenantId
              ? "waiting for tenant…"
              : isBootstrapping
                ? "creating…"
                : (sessionId ?? "unavailable")}
          </span>
          {latestTurn ? (
            <span>
              <span className="text-neutral-500">turn_index: </span>
              {latestTurn.turn_meta.turn_index}
            </span>
          ) : null}
        </div>

        {errorMessage ? (
          <p className="mt-2 rounded border border-red-400 bg-red-50 px-3 py-2 font-mono text-sm text-red-800 dark:border-red-700 dark:bg-red-950 dark:text-red-200">
            {errorMessage}
          </p>
        ) : null}
      </div>

      <div className="grid flex-1 gap-3 p-4 lg:grid-cols-[minmax(280px,1fr)_minmax(360px,1.2fr)]">
        <div className="min-h-[320px] lg:min-h-0">
          <ConversationViewer history={conversationHistory} />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <IntentViewer nlu={latestTurn?.nlu ?? null} />
          <DecisionViewer decision={latestTurn?.decision ?? null} />
          <ActionViewer action={latestTurn?.action ?? null} />
          <PerformanceViewer performance={latestTurn?.performance ?? null} />
          <div className="sm:col-span-2">
            <StateViewer state={latestTurn?.state ?? null} />
          </div>
        </div>
      </div>
    </div>
  );
}
