"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";

import { AuthBrandHeader, AuthShell } from "@/components/auth";
import { BusinessHoursEditor } from "@/components/onboarding/BusinessHoursEditor";
import { OnboardingProgress } from "@/components/onboarding/OnboardingProgress";
import { ServicesEditor } from "@/components/onboarding/ServicesEditor";
import {
  StudioStep,
  type StudioDraft,
} from "@/components/onboarding/StudioStep";
import { WebsiteImportStep } from "@/components/onboarding/WebsiteImportStep";
import {
  ensureOnboardingTenant,
  updateTenantStudio,
} from "@/lib/ensure-tenant";
import {
  defaultHours,
  hoursFromEnrichment,
  toBusinessHoursPayload,
  validateHours,
  type DayHoursRow,
  type DayKey,
} from "@/lib/onboarding-hours";
import {
  catalogToEditable,
  toServiceCreate,
  validateEditableServices,
  type EditableService,
} from "@/lib/onboarding-services";
import {
  fetchMyProfile,
  saveAccountIntent,
  saveSelectedPlanAndFinish,
  ProfileApiError,
  type Profile,
} from "@/lib/profile-api";
import {
  bulkReplaceServices,
  enrichOnboardingStream,
  SignupApiError,
  updateBusinessHours,
  type EnrichProgressEvent,
  type OnboardingEnrichmentResult,
} from "@/lib/signup-api";
import { getSupabase } from "@/lib/supabase";

type View =
  | "loading"
  | "website"
  | "studio"
  | "hours"
  | "services"
  | "finishing";

type StudioAutofill = Partial<Record<keyof StudioDraft, boolean>>;

function emptyStudio(): StudioDraft {
  return { name: "", location: "", phone: "" };
}

export default function OnboardingPage() {
  const router = useRouter();
  const supabase = getSupabase();
  const enrichAbortRef = useRef<AbortController | null>(null);

  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(() => !supabase);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [view, setView] = useState<View>("loading");
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [tenantBusy, setTenantBusy] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [websiteUrl, setWebsiteUrl] = useState("");
  const [enrichEvents, setEnrichEvents] = useState<EnrichProgressEvent[]>([]);
  const [enrichPreparing, setEnrichPreparing] = useState(false);
  const [enrichResult, setEnrichResult] =
    useState<OnboardingEnrichmentResult | null>(null);

  const [studio, setStudio] = useState<StudioDraft>(emptyStudio);
  const [studioAutofill, setStudioAutofill] = useState<StudioAutofill>({});
  const [services, setServices] = useState<EditableService[]>([]);
  const [hours, setHours] =
    useState<Record<DayKey, DayHoursRow>>(defaultHours);
  const [hoursAutofilled, setHoursAutofilled] = useState<boolean | null>(null);
  const [hoursSourceHint, setHoursSourceHint] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => {
      sub.subscription.unsubscribe();
      enrichAbortRef.current?.abort();
    };
  }, [supabase]);

  useEffect(() => {
    if (!authReady) {
      return;
    }
    if (!supabase) {
      setView("website");
      setError(
        "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
      );
      return;
    }
    if (!session) {
      router.replace("/auth/login");
      return;
    }

    let cancelled = false;
    setView("loading");
    setError(null);

    void (async () => {
      try {
        let next = await fetchMyProfile(supabase, session);
        if (cancelled) {
          return;
        }

        if (next.onboarding_status === "done") {
          router.replace("/dashboard");
          return;
        }

        // New flow skips intent + pricing. Legacy users who already finished
        // hours (old pricing step) are closed out on the free plan.
        if (next.onboarding_status === "hours_confirmed") {
          setView("finishing");
          next = await saveSelectedPlanAndFinish(
            supabase,
            session.user.id,
            "free",
          );
          if (cancelled) {
            return;
          }
          setProfile(next);
          router.replace("/dashboard");
          return;
        }

        if (
          !next.account_intent ||
          next.account_intent === "works_at_salon" ||
          next.onboarding_status === "pending" ||
          next.onboarding_status === "intent_selected" ||
          next.onboarding_status === "awaiting_invite"
        ) {
          next = await saveAccountIntent(
            supabase,
            session.user.id,
            "runs_salon",
          );
          if (cancelled) {
            return;
          }
        }

        setProfile(next);
        // Legacy: services were already saved; resume at hours.
        if (next.onboarding_status === "services_confirmed") {
          setView("hours");
          return;
        }
        setView("website");
      } catch (err) {
        if (cancelled) {
          return;
        }
        setError(
          err instanceof ProfileApiError
            ? err.message
            : "Could not load your profile.",
        );
        setView("website");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, router, session, supabase]);

  async function ensureTenant(): Promise<string> {
    if (!supabase || !session) {
      throw new SignupApiError("Sign in required");
    }
    if (tenantId) {
      return tenantId;
    }
    setTenantBusy(true);
    try {
      const id = await ensureOnboardingTenant(
        supabase,
        session.user.id,
        session.access_token,
      );
      setTenantId(id);
      return id;
    } finally {
      setTenantBusy(false);
    }
  }

  function applyEnrichment(result: OnboardingEnrichmentResult | null) {
    const places = result?.places_details;
    const nextStudio: StudioDraft = {
      name: places?.name?.trim() || "",
      location: places?.formatted_address?.trim() || "",
      phone: places?.phone?.trim() || "",
    };
    setStudio(nextStudio);
    setStudioAutofill({
      name: Boolean(nextStudio.name),
      location: Boolean(nextStudio.location),
      phone: Boolean(nextStudio.phone),
    });

    const items = result?.service_catalog?.items ?? [];
    setServices(items.length > 0 ? catalogToEditable(items) : []);

    const fromPlaces = Boolean(places?.weekday_text?.length);
    const fromProfile = Boolean(
      result?.salon_profile?.business_hours &&
        Object.keys(result.salon_profile.business_hours).length > 0,
    );
    const foundHours = fromPlaces || fromProfile;
    setHours(
      hoursFromEnrichment({
        weekdayText: places?.weekday_text,
        profileHours: result?.salon_profile?.business_hours,
      }),
    );
    setHoursAutofilled(foundHours);
    setHoursSourceHint(
      foundHours
        ? "Auto-filled from Google. Toggle to adjust."
        : "We couldn’t find hours online. Set them manually.",
    );
  }

  async function handleWebsiteImport() {
    if (!session) {
      return;
    }
    const trimmed = websiteUrl.trim();
    if (!trimmed) {
      setError("Enter your business page URL.");
      return;
    }
    const normalizedUrl = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;

    setBusy(true);
    setEnrichPreparing(true);
    setEnrichEvents([]);
    setEnrichResult(null);
    setError(null);
    enrichAbortRef.current?.abort();
    const controller = new AbortController();
    enrichAbortRef.current = controller;

    try {
      await ensureTenant();
      setEnrichPreparing(false);
      const result = await enrichOnboardingStream(
        {
          serpResult: {
            name: "Salon",
            formatted_address: "Unknown",
            lat: 0,
            lng: 0,
            website: normalizedUrl,
          },
          accessToken: session.access_token,
        },
        (event) => {
          setEnrichEvents((prev) => [...prev, event]);
        },
        controller.signal,
      );

      setEnrichResult(result);
      applyEnrichment(result);
      setView("studio");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setError(
        err instanceof SignupApiError
          ? err.message
          : "Website import failed. Try again or enter details manually.",
      );
    } finally {
      setBusy(false);
      setEnrichPreparing(false);
    }
  }

  function handleWebsiteSkip() {
    setError(null);
    setEnrichEvents([]);
    setEnrichResult(null);
    setStudio(emptyStudio());
    setStudioAutofill({});
    setServices([]);
    setHours(defaultHours());
    setHoursAutofilled(null);
    setHoursSourceHint(null);
    setView("studio");
  }

  async function handleSaveStudio() {
    if (!supabase || !session) {
      return;
    }
    const name = studio.name.trim();
    const location = studio.location.trim();
    if (!name || !location) {
      setError("Studio name and location are required.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const id = await ensureTenant();
      await updateTenantStudio(supabase, id, {
        name,
        address: location,
        phone: studio.phone,
      });
      if (name) {
        await supabase
          .from("profiles")
          .update({ display_name: name })
          .eq("id", session.user.id);
      }
      setView("hours");
    } catch (err) {
      setError(
        err instanceof SignupApiError
          ? err.message
          : "Could not save studio details.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveHours() {
    if (!supabase || !session) {
      return;
    }
    const validationError = validateHours(hours);
    if (validationError) {
      setError(validationError);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const id = await ensureTenant();
      await updateBusinessHours(
        id,
        session.access_token,
        toBusinessHoursPayload(hours),
      );
      // Legacy path already has services saved — finish onboarding.
      if (profile?.onboarding_status === "services_confirmed") {
        const next = await saveSelectedPlanAndFinish(
          supabase,
          session.user.id,
          "free",
        );
        setProfile(next);
        router.replace("/dashboard");
        return;
      }
      setView("services");
    } catch (err) {
      setError(
        err instanceof SignupApiError || err instanceof ProfileApiError
          ? err.message
          : "Could not save business hours.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveServices() {
    if (!supabase || !session) {
      return;
    }
    const validationError = validateEditableServices(services);
    if (validationError) {
      setError(validationError);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const id = await ensureTenant();
      const payload = services
        .filter((row) => row.name.trim())
        .map(toServiceCreate);
      await bulkReplaceServices(id, session.access_token, payload);
      const next = await saveSelectedPlanAndFinish(
        supabase,
        session.user.id,
        "free",
      );
      setProfile(next);
      router.replace("/dashboard");
    } catch (err) {
      setError(
        err instanceof SignupApiError || err instanceof ProfileApiError
          ? err.message
          : "Could not save services.",
      );
    } finally {
      setBusy(false);
    }
  }

  const progressStep: 1 | 2 | 3 | null =
    view === "studio" ? 1 : view === "hours" ? 2 : view === "services" ? 3 : null;

  const fillShell =
    view === "studio" || view === "hours" || view === "services";

  return (
    <AuthShell fill={fillShell}>
      <div className="onboarding-topbar">
        <AuthBrandHeader />
        {progressStep ? <OnboardingProgress current={progressStep} /> : null}
      </div>

      {view === "loading" || view === "finishing" ? (
        <p className="auth-subtitle">
          {view === "finishing"
            ? "Finishing your setup…"
            : "Loading your onboarding…"}
        </p>
      ) : null}

      {error && view !== "website" && view !== "studio" && view !== "hours" && view !== "services" ? (
        <p className="auth-error">{error}</p>
      ) : null}

      {view === "website" ? (
        <WebsiteImportStep
          url={websiteUrl}
          busy={busy || tenantBusy}
          preparing={enrichPreparing}
          events={enrichEvents}
          result={enrichResult}
          error={error}
          onUrlChange={setWebsiteUrl}
          onSubmit={() => {
            void handleWebsiteImport();
          }}
          onSkip={handleWebsiteSkip}
        />
      ) : null}

      {view === "studio" ? (
        <StudioStep
          studio={studio}
          autofilled={studioAutofill}
          busy={busy || tenantBusy}
          error={error}
          onChange={(next) => {
            setStudioAutofill((prev) => ({
              name: Boolean(prev.name && next.name === studio.name),
              location: Boolean(
                prev.location && next.location === studio.location,
              ),
              phone: Boolean(prev.phone && next.phone === studio.phone),
            }));
            setStudio(next);
          }}
          onSubmit={() => {
            void handleSaveStudio();
          }}
          onBack={() => {
            setError(null);
            setView("website");
          }}
        />
      ) : null}

      {view === "hours" ? (
        <BusinessHoursEditor
          hours={hours}
          busy={busy || tenantBusy}
          error={error}
          sourceHint={hoursSourceHint}
          hoursAutofilled={hoursAutofilled}
          onChange={setHours}
          onSubmit={() => {
            void handleSaveHours();
          }}
          onBack={() => {
            setError(null);
            setView("studio");
          }}
        />
      ) : null}

      {view === "services" ? (
        <ServicesEditor
          services={services}
          busy={busy || tenantBusy}
          error={error}
          onChange={setServices}
          onSubmit={() => {
            void handleSaveServices();
          }}
          onBack={() => {
            setError(null);
            setView("hours");
          }}
        />
      ) : null}
    </AuthShell>
  );
}
