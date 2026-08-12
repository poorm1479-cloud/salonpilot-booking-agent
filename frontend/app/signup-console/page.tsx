"use client";

import Link from "next/link";
import { FormEvent, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";

import { PhoneProvisioningStatus } from "@/components/PhoneProvisioningStatus";
import { EnrichmentProgress } from "@/components/EnrichmentProgress";
import { getSupabase } from "@/lib/supabase/client";
import {
  createTenant,
  enrichOnboardingStream,
  fetchIanaTimezones,
  resolveTimezoneFromZip,
  searchPlaces,
  SignupApiError,
  type EnrichProgressEvent,
  type OnboardingEnrichmentResult,
  type PlaceSearchResult,
} from "@/lib/http/signup";

import { TENANT_STORAGE_KEY } from "@/lib/tenant-storage";

export default function SignupConsolePage() {
  const supabase = getSupabase();

  const searchAbortRef = useRef<AbortController | null>(null);
  const enrichAbortRef = useRef<AbortController | null>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [selectedFromSearch, setSelectedFromSearch] = useState(false);

  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [googlePlaceId, setGooglePlaceId] = useState<string | null>(null);
  const [salonName, setSalonName] = useState("");
  const [address, setAddress] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [autoResolvedTimezone, setAutoResolvedTimezone] = useState<string | null>(
    null,
  );
  const [selectedTimezone, setSelectedTimezone] = useState("");
  const [ianaTimezones, setIanaTimezones] = useState<string[]>([]);
  const [timezoneResolveBusy, setTimezoneResolveBusy] = useState(false);
  const [timezoneResolveError, setTimezoneResolveError] = useState<string | null>(
    null,
  );
  const [searchTimezonePreview, setSearchTimezonePreview] = useState("");
  const [manualMode, setManualMode] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdTenantId, setCreatedTenantId] = useState<string | null>(null);
  const [createdAccessToken, setCreatedAccessToken] = useState<string | null>(
    null,
  );
  const [enrichBusy, setEnrichBusy] = useState(false);
  const [enrichEvents, setEnrichEvents] = useState<EnrichProgressEvent[]>([]);
  const [enrichResult, setEnrichResult] =
    useState<OnboardingEnrichmentResult | null>(null);
  const [enrichError, setEnrichError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      return;
    }
    void supabase.auth.getSession().then(({ data }) => {
      setSession((prev) =>
        prev?.access_token === data.session?.access_token ? prev : data.session,
      );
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

  useEffect(() => {
    if (!manualMode || ianaTimezones.length > 0) {
      return;
    }
    void fetchIanaTimezones()
      .then(setIanaTimezones)
      .catch((err) => {
        setSubmitError(
          err instanceof SignupApiError ? err.message : "Failed to load timezones",
        );
      });
  }, [manualMode, ianaTimezones.length]);

  useEffect(() => {
    if (manualMode) {
      return;
    }

    const trimmed = searchQuery.trim();
    if (trimmed.length < 3) {
      const clearTimer = window.setTimeout(() => {
        setSearchResults([]);
        setSearchError(null);
        setSearchBusy(false);
      }, 0);
      return () => {
        window.clearTimeout(clearTimer);
      };
    }

    if (selectedFromSearch) {
      return;
    }

    const timer = window.setTimeout(() => {
      if (!session?.access_token) {
        setSearchBusy(false);
        setSearchResults([]);
        setSearchError("Sign in to search for your salon.");
        return;
      }

      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;

      setSearchBusy(true);
      setSearchError(null);

      void searchPlaces(trimmed, controller.signal, session.access_token)
        .then((results) => {
          if (controller.signal.aborted) {
            return;
          }
          setSearchResults(results);
          setShowSearchResults(true);
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === "AbortError") {
            return;
          }
          setSearchResults([]);
          setSearchError(
            err instanceof SignupApiError ? err.message : "Search failed",
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setSearchBusy(false);
          }
        });
    }, 1400);

    return () => {
      window.clearTimeout(timer);
    };
  }, [searchQuery, manualMode, selectedFromSearch, session?.access_token]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      enrichAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setShowSearchResults(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  function selectSearchResult(result: PlaceSearchResult) {
    const token = session?.access_token;
    if (!token) {
      setEnrichError("Sign in to enrich salon details.");
      return;
    }

    setSelectedFromSearch(true);
    setSearchQuery(result.name);
    setSalonName(result.name);
    setAddress(result.formatted_address);
    setLat(result.lat);
    setLng(result.lng);
    setGooglePlaceId(result.google_place_id ?? null);
    setSearchResults([]);
    setShowSearchResults(false);
    setSearchError(null);

    enrichAbortRef.current?.abort();
    const controller = new AbortController();
    enrichAbortRef.current = controller;
    setEnrichBusy(true);
    setEnrichEvents([]);
    setEnrichResult(null);
    setEnrichError(null);

    void enrichOnboardingStream(
      {
        placeId: result.google_place_id ?? null,
        serpResult: result,
        accessToken: token,
      },
      (event) => {
        if (controller.signal.aborted) {
          return;
        }
        setEnrichEvents((prev) => [...prev, event]);
        if (event.type === "error") {
          setEnrichError(event.message);
        }
        if (event.type === "result") {
          const places = event.data.places_details;
          if (places) {
            setSalonName(places.name || result.name);
            setAddress(places.formatted_address || result.formatted_address);
            setLat(places.lat);
            setLng(places.lng);
            setGooglePlaceId(places.place_id || result.google_place_id || null);
          }
          setEnrichResult(event.data);
        }
      },
      controller.signal,
    )
      .then((resultPayload) => {
        if (controller.signal.aborted) {
          return;
        }
        if (resultPayload) {
          setEnrichResult(resultPayload);
        }
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setEnrichError(
          err instanceof SignupApiError
            ? err.message
            : "Could not enrich salon details",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setEnrichBusy(false);
        }
      });
  }

  function resetSearchSelection() {
    enrichAbortRef.current?.abort();
    setSelectedFromSearch(false);
    setLat(null);
    setLng(null);
    setGooglePlaceId(null);
    setSalonName("");
    setAddress("");
    setSearchTimezonePreview("");
    setEnrichBusy(false);
    setEnrichEvents([]);
    setEnrichResult(null);
    setEnrichError(null);
  }

  async function resolveZipTimezone(zip: string) {
    const trimmed = zip.trim();
    if (trimmed.length < 5) {
      return;
    }
    setTimezoneResolveBusy(true);
    setTimezoneResolveError(null);
    try {
      const resolved = await resolveTimezoneFromZip(trimmed);
      setAutoResolvedTimezone(resolved);
      setSelectedTimezone(resolved);
    } catch (err) {
      setAutoResolvedTimezone(null);
      setSelectedTimezone("");
      setTimezoneResolveError(
        err instanceof SignupApiError ? err.message : "Could not resolve timezone",
      );
    } finally {
      setTimezoneResolveBusy(false);
    }
  }

  async function handleAuth(event: FormEvent) {
    event.preventDefault();
    if (!supabase) {
      setAuthError("Configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        const signUp = await supabase.auth.signUp({ email, password });
        if (signUp.error) {
          throw signUp.error;
        }
        setAuthError("Check your email to confirm sign-up, then sign in again.");
        return;
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitError(null);

    const token = session?.access_token;
    if (!token) {
      setSubmitError("Sign in first so the backend can verify your account.");
      return;
    }

    if (!manualMode && (lat == null || lng == null)) {
      setSubmitError("Pick a salon from the search results.");
      return;
    }

    if (manualMode) {
      if (!salonName.trim() || !address.trim() || !zipCode.trim()) {
        setSubmitError("Manual mode requires salon name, address, and zip code.");
        return;
      }
    }

    setSubmitBusy(true);
    try {
      let confirmedTimezone: string | undefined;
      if (manualMode) {
        let resolved = autoResolvedTimezone;
        if (!resolved) {
          resolved = await resolveTimezoneFromZip(zipCode);
          setAutoResolvedTimezone(resolved);
          if (!selectedTimezone) {
            setSelectedTimezone(resolved);
          }
        }
        const effectiveSelected = selectedTimezone || resolved;
        if (effectiveSelected !== resolved) {
          confirmedTimezone = effectiveSelected;
        }
      }

      console.log("[create-tenant] access_token exists:", !!session?.access_token);
      console.log(
        "[create-tenant] access_token prefix:",
        session?.access_token?.slice(0, 20),
      );
      console.log("[create-tenant] token length:", session?.access_token?.length);

      const result = await createTenant({
        accessToken: token,
        salonName: salonName,
        address: manualMode ? address : address,
        zipCode: manualMode ? zipCode : undefined,
        confirmedTimezone: manualMode ? confirmedTimezone : undefined,
        lat: manualMode ? undefined : lat ?? undefined,
        lng: manualMode ? undefined : lng ?? undefined,
        googlePlaceId: manualMode ? undefined : googlePlaceId ?? undefined,
      });
      setCreatedTenantId(result.tenant_id);
      setCreatedAccessToken(token);
      if (manualMode) {
        setSelectedTimezone(result.timezone);
      } else {
        setSearchTimezonePreview(result.timezone);
      }
      if (typeof window !== "undefined") {
        window.localStorage.setItem(TENANT_STORAGE_KEY, result.tenant_id);
      }
    } catch (err) {
      setSubmitError(
        err instanceof SignupApiError ? err.message : "Unexpected error",
      );
    } finally {
      setSubmitBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-8">
      <h1 className="text-xl font-semibold">Salon signup console (legacy)</h1>
      <p className="mt-1 text-sm text-neutral-600">
        E2E/dev tenant onboarding. Product auth lives at{" "}
        <Link className="underline" href="/auth/login">
          /auth/login
        </Link>
        .
      </p>

      <section className="mt-6 space-y-3 rounded border border-neutral-300 p-4">
        <h2 className="text-sm font-medium uppercase tracking-wide text-neutral-500">
          Account
        </h2>
        {!supabase ? (
          <p className="text-sm text-amber-800">
            Supabase client env is missing. Set NEXT_PUBLIC_SUPABASE_URL and
            NEXT_PUBLIC_SUPABASE_ANON_KEY, or paste a JWT in backend tests only.
          </p>
        ) : session ? (
          <p className="font-mono text-xs">Signed in as {session.user.email}</p>
        ) : (
          <form className="flex flex-col gap-2" onSubmit={handleAuth}>
            <input
              className="rounded border px-3 py-2 text-sm"
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email"
              type="email"
              value={email}
            />
            <input
              className="rounded border px-3 py-2 text-sm"
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              type="password"
              value={password}
            />
            <button
              className="rounded bg-neutral-900 px-3 py-2 text-sm text-white disabled:opacity-50"
              disabled={authBusy}
              type="submit"
            >
              {authBusy ? "Working…" : "Sign in / sign up"}
            </button>
          </form>
        )}
        {authError ? <p className="text-sm text-red-700">{authError}</p> : null}
      </section>

      <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
        {!manualMode ? (
          <div ref={searchContainerRef} className="relative">
            <label className="flex flex-col gap-1 text-sm">
              Salon search
              <input
                className="rounded border px-3 py-2 disabled:bg-neutral-100"
                disabled={!session?.access_token}
                onChange={(e) => {
                  resetSearchSelection();
                  setSearchQuery(e.target.value);
                }}
                placeholder={
                  session?.access_token
                    ? "Start typing your salon name…"
                    : "Sign in above to search…"
                }
                type="text"
                value={searchQuery}
              />
            </label>
            {searchBusy ? (
              <p className="mt-1 text-xs text-neutral-500">Searching…</p>
            ) : null}
            {searchError ? (
              <p className="mt-1 text-xs text-red-700">{searchError}</p>
            ) : null}
            {showSearchResults && searchResults.length > 0 ? (
              <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-y-auto rounded border border-neutral-300 bg-white shadow-md">
                {searchResults.map((result) => (
                  <li key={`${result.name}-${result.formatted_address}`}>
                    <button
                      className="w-full px-3 py-2 text-left text-sm hover:bg-neutral-100"
                      onClick={() => selectSearchResult(result)}
                      type="button"
                    >
                      <span className="block font-medium">{result.name}</span>
                      <span className="block text-xs text-neutral-600">
                        {result.formatted_address}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {showSearchResults &&
            !searchBusy &&
            searchQuery.trim().length >= 3 &&
            searchResults.length === 0 &&
            !searchError ? (
              <p className="mt-1 text-xs text-neutral-500">No results found.</p>
            ) : null}
          </div>
        ) : null}

        <button
          className="text-sm text-neutral-700 underline"
          onClick={() => {
            setManualMode((v) => !v);
            resetSearchSelection();
            setSearchQuery("");
            setZipCode("");
            setAutoResolvedTimezone(null);
            setSelectedTimezone("");
            setTimezoneResolveError(null);
          }}
          type="button"
        >
          {manualMode ? "Back to salon search" : "This isn&apos;t right — enter manually"}
        </button>

        <label className="flex flex-col gap-1 text-sm">
          Display name
          <input
            className="rounded border px-3 py-2"
            onChange={(e) => setSalonName(e.target.value)}
            value={salonName}
          />
        </label>

        {manualMode ? (
          <>
            <label className="flex flex-col gap-1 text-sm">
              Address
              <input
                className="rounded border px-3 py-2"
                onChange={(e) => setAddress(e.target.value)}
                value={address}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Zip code
              <input
                className="rounded border px-3 py-2"
                inputMode="numeric"
                onBlur={() => void resolveZipTimezone(zipCode)}
                onChange={(e) => {
                  setZipCode(e.target.value);
                  setAutoResolvedTimezone(null);
                  setTimezoneResolveError(null);
                }}
                placeholder="e.g. 60601"
                required
                value={zipCode}
              />
            </label>
            {timezoneResolveBusy ? (
              <p className="text-sm text-neutral-500">Resolving timezone from zip…</p>
            ) : null}
            {timezoneResolveError ? (
              <p className="text-sm text-red-700">{timezoneResolveError}</p>
            ) : null}
            <label className="flex flex-col gap-1 text-sm">
              Timezone
              <select
                className="rounded border px-3 py-2"
                disabled={ianaTimezones.length === 0}
                onChange={(e) => setSelectedTimezone(e.target.value)}
                value={selectedTimezone}
              >
                <option value="">
                  {autoResolvedTimezone
                    ? "Select to override…"
                    : "Enter zip code to resolve…"}
                </option>
                {ianaTimezones.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                    {tz === autoResolvedTimezone ? " (suggested)" : ""}
                  </option>
                ))}
              </select>
            </label>
            {autoResolvedTimezone ? (
              <p className="text-xs text-neutral-500">
                Suggested from zip:{" "}
                <span className="font-mono">{autoResolvedTimezone}</span>
              </p>
            ) : null}
          </>
        ) : (
          <div className="rounded border border-neutral-200 bg-neutral-50 p-3 text-sm">
            <p>
              <span className="text-neutral-500">Address: </span>
              {address || "—"}
            </p>
            <p className="mt-1">
              <span className="text-neutral-500">Timezone: </span>
              {searchTimezonePreview || "Resolved after submit"}
            </p>
            {lat != null && lng != null ? (
              <p className="mt-1 font-mono text-xs text-neutral-500">
                {lat.toFixed(5)}, {lng.toFixed(5)}
              </p>
            ) : null}
            {googlePlaceId ? (
              <p className="mt-1 font-mono text-xs text-neutral-500">
                place_id: {googlePlaceId}
              </p>
            ) : null}
          </div>
        )}

        {!manualMode && selectedFromSearch ? (
          <EnrichmentProgress
            busy={enrichBusy}
            error={enrichError}
            events={enrichEvents}
            result={enrichResult}
          />
        ) : null}

        <button
          className="w-full rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          disabled={submitBusy || enrichBusy}
          type="submit"
        >
          {submitBusy
            ? "Creating tenant…"
            : enrichBusy
              ? "Analyzing salon…"
              : "Create salon tenant"}
        </button>

        {submitError ? (
          <p className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
            {submitError}
          </p>
        ) : null}

        {createdTenantId && createdAccessToken ? (
          <div className="space-y-2">
            <p className="rounded border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-900">
              Created tenant <span className="font-mono">{createdTenantId}</span>. Stored
              in localStorage key{" "}
              <span className="font-mono">{TENANT_STORAGE_KEY}</span>.{" "}
              <Link className="font-medium underline" href="/onboarding/review">
                Review and confirm
              </Link>
              {" · "}
              <Link className="font-medium underline" href="/debug">
                Go to debug console
              </Link>
            </p>
            <PhoneProvisioningStatus
              accessToken={createdAccessToken}
              tenantId={createdTenantId}
            />
          </div>
        ) : null}
      </form>
    </div>
  );
}
