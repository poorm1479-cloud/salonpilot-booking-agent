"use client";

import Script from "next/script";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { createClient, type Session } from "@supabase/supabase-js";

import {
  createTenant,
  fetchIanaTimezones,
  resolveTimezoneFromZip,
  SignupApiError,
} from "@/lib/signup-api";

import { TENANT_STORAGE_KEY } from "@/lib/tenant-storage";

type PlacesAutocomplete = {
  addListener: (event: string, handler: () => void) => void;
  getPlace: () => {
    place_id?: string;
    name?: string;
    formatted_address?: string;
  };
};

type GoogleMapsWindow = Window & {
  google?: {
    maps: {
      places: {
        Autocomplete: new (
          input: HTMLInputElement,
          opts?: { types?: string[]; sessionToken?: unknown },
        ) => PlacesAutocomplete;
        AutocompleteSessionToken: new () => unknown;
      };
    };
  };
};

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return null;
  }
  return createClient(url, anonKey);
}

export default function SignupPage() {
  const supabase = getSupabase();
  const mapsKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

  const inputRef = useRef<HTMLInputElement>(null);
  const autocompleteRef = useRef<PlacesAutocomplete | null>(null);
  const sessionTokenRef = useRef<unknown>(null);

  const [mapsReady, setMapsReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [placeId, setPlaceId] = useState<string | null>(null);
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
  const [placesTimezonePreview, setPlacesTimezonePreview] = useState("");
  const [manualMode, setManualMode] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdTenantId, setCreatedTenantId] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      return;
    }
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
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

  const bindAutocomplete = useCallback(() => {
    const g = (window as GoogleMapsWindow).google;
    const input = inputRef.current;
    if (!g?.maps?.places || !input || autocompleteRef.current) {
      return;
    }

    sessionTokenRef.current = new g.maps.places.AutocompleteSessionToken();
    autocompleteRef.current = new g.maps.places.Autocomplete(input, {
      types: ["establishment"],
      sessionToken: sessionTokenRef.current,
    });

    autocompleteRef.current.addListener("place_changed", () => {
      const place = autocompleteRef.current?.getPlace();
      if (!place?.place_id) {
        return;
      }
      setPlaceId(place.place_id);
      setSalonName(place.name ?? "");
      setAddress(place.formatted_address ?? "");
      setManualMode(false);
      sessionTokenRef.current = null;
    });
  }, []);

  useEffect(() => {
    if (mapsReady) {
      bindAutocomplete();
    }
  }, [mapsReady, bindAutocomplete]);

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

    if (!manualMode && !placeId) {
      setSubmitError("Pick a salon from the autocomplete list.");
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

      const result = await createTenant({
        accessToken: token,
        placeId: manualMode ? null : placeId,
        salonName: salonName,
        address: manualMode ? address : undefined,
        zipCode: manualMode ? zipCode : undefined,
        confirmedTimezone: manualMode ? confirmedTimezone : undefined,
      });
      setCreatedTenantId(result.tenant_id);
      if (manualMode) {
        setSelectedTimezone(result.timezone);
      } else {
        setPlacesTimezonePreview(result.timezone);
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
      {mapsKey ? (
        <Script
          src={`https://maps.googleapis.com/maps/api/js?key=${mapsKey}&libraries=places`}
          strategy="afterInteractive"
          onLoad={() => setMapsReady(true)}
        />
      ) : null}

      <h1 className="text-xl font-semibold">Salon signup</h1>
      <p className="mt-1 text-sm text-neutral-600">
        Find your salon with Google Places, then create your tenant on the backend.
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
          <label className="flex flex-col gap-1 text-sm">
            Salon search
            <input
              ref={inputRef}
              className="rounded border px-3 py-2"
              disabled={!mapsKey}
              placeholder={
                mapsKey ? "Start typing your salon name…" : "Set NEXT_PUBLIC_GOOGLE_MAPS_API_KEY"
              }
              type="text"
            />
          </label>
        ) : null}

        <button
          className="text-sm text-neutral-700 underline"
          onClick={() => {
            setManualMode((v) => !v);
            setPlaceId(null);
            setZipCode("");
            setAutoResolvedTimezone(null);
            setSelectedTimezone("");
            setTimezoneResolveError(null);
          }}
          type="button"
        >
          {manualMode ? "Back to Places search" : "This isn&apos;t right — enter manually"}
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
              {placesTimezonePreview || "Resolved after submit"}
            </p>
            {placeId ? (
              <p className="mt-1 font-mono text-xs text-neutral-500">place_id: {placeId}</p>
            ) : null}
          </div>
        )}

        <button
          className="w-full rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          disabled={submitBusy}
          type="submit"
        >
          {submitBusy ? "Creating tenant…" : "Create salon tenant"}
        </button>

        {submitError ? (
          <p className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
            {submitError}
          </p>
        ) : null}

        {createdTenantId ? (
          <p className="rounded border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-900">
            Created tenant <span className="font-mono">{createdTenantId}</span>. Stored in
            localStorage key <span className="font-mono">{TENANT_STORAGE_KEY}</span> (no global
            auth/tenant provider yet — wire sessions to this id in a follow-up).
          </p>
        ) : null}
      </form>
    </div>
  );
}
