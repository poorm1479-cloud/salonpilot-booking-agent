"use client";

import { useEffect, useRef, useState } from "react";

import {
  getTenant,
  retryPhoneProvisioning,
  SignupApiError,
} from "@/lib/http/signup";

type PhoneProvisioningStatusProps = {
  tenantId: string;
  accessToken: string;
};

const POLL_START_MS = 2000;
const POLL_BACKOFF = 1.5;
const POLL_MAX_MS = 10000;
const POLL_TOTAL_MS = 40000;

function formatE164ForDisplay(e164: string): string {
  const match = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  if (match) {
    return `+1 (${match[1]}) ${match[2]}-${match[3]}`;
  }
  return e164;
}

export function PhoneProvisioningStatus({
  tenantId,
  accessToken,
}: PhoneProvisioningStatusProps) {
  const [phoneNumber, setPhoneNumber] = useState<string | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [retryBusy, setRetryBusy] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const timeoutRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);
  const startedAtRef = useRef(0);

  const requestKey = `${tenantId}\0${accessToken}`;
  const [seenKey, setSeenKey] = useState(requestKey);
  if (requestKey !== seenKey) {
    setSeenKey(requestKey);
    setPhoneNumber(null);
    setTimedOut(false);
    setRetryError(null);
  }

  useEffect(() => {
    cancelledRef.current = false;
    startedAtRef.current = Date.now();

    let delay = POLL_START_MS;

    const clearScheduled = () => {
      if (timeoutRef.current != null) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };

    async function poll() {
      if (cancelledRef.current) {
        return;
      }

      try {
        const details = await getTenant(tenantId, accessToken);
        if (cancelledRef.current) {
          return;
        }
        if (details.twilio_phone_number) {
          setPhoneNumber(details.twilio_phone_number);
          return;
        }
      } catch {
        // Keep polling through transient errors until the overall timeout.
      }

      if (cancelledRef.current) {
        return;
      }

      const elapsed = Date.now() - startedAtRef.current;
      if (elapsed >= POLL_TOTAL_MS) {
        setTimedOut(true);
        return;
      }

      const wait = Math.min(delay, POLL_MAX_MS, POLL_TOTAL_MS - elapsed);
      delay = Math.min(delay * POLL_BACKOFF, POLL_MAX_MS);
      timeoutRef.current = window.setTimeout(() => {
        void poll();
      }, wait);
    }

    void poll();

    return () => {
      cancelledRef.current = true;
      clearScheduled();
    };
  }, [tenantId, accessToken]);

  async function handleRetry() {
    setRetryBusy(true);
    setRetryError(null);
    try {
      const details = await retryPhoneProvisioning(tenantId, accessToken);
      if (details.twilio_phone_number) {
        setPhoneNumber(details.twilio_phone_number);
        setTimedOut(false);
        return;
      }
      setRetryError("Provisioning finished, but no phone number was returned. Try again.");
    } catch (err) {
      if (err instanceof SignupApiError && err.status === 409) {
        try {
          const details = await getTenant(tenantId, accessToken);
          if (details.twilio_phone_number) {
            setPhoneNumber(details.twilio_phone_number);
            setTimedOut(false);
            return;
          }
          setRetryError(
            "A phone number may already be assigned, but it could not be loaded. Try again.",
          );
        } catch (fetchErr) {
          setRetryError(
            fetchErr instanceof SignupApiError
              ? fetchErr.message
              : "Could not load your phone number after provisioning.",
          );
        }
        return;
      }
      setRetryError(
        err instanceof SignupApiError
          ? err.message
          : "Phone number provisioning failed. Try again.",
      );
    } finally {
      setRetryBusy(false);
    }
  }

  if (phoneNumber) {
    return (
      <div className="rounded border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-900">
        Your booking phone number:{" "}
        <span className="font-mono">{formatE164ForDisplay(phoneNumber)}</span>
      </div>
    );
  }

  if (timedOut) {
    return (
      <div className="space-y-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        <p>This is taking longer than expected.</p>
        {retryError ? <p className="text-red-700">{retryError}</p> : null}
        <button
          className="rounded bg-neutral-900 px-3 py-2 text-sm text-white disabled:opacity-50"
          disabled={retryBusy}
          onClick={() => void handleRetry()}
          type="button"
        >
          {retryBusy ? "Trying again…" : "Try again"}
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 rounded border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-700">
      <span
        aria-hidden
        className="inline-block h-3 w-3 animate-pulse rounded-full bg-neutral-400"
      />
      Setting up your phone number…
    </div>
  );
}
