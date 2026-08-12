"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";

import { BusinessHoursEditor } from "@/components/onboarding/BusinessHoursEditor";
import { OnboardingDoneStep } from "@/components/onboarding/OnboardingDoneStep";
import { OnboardingImportProgress } from "@/components/onboarding/OnboardingImportProgress";
import { OnboardingShell } from "@/components/onboarding/OnboardingShell";
import { OnboardingStepHeader } from "@/components/onboarding/OnboardingStepHeader";
import { ServicesEditor } from "@/components/onboarding/ServicesEditor";
import { ServicesImportSheet } from "@/components/onboarding/ServicesImportSheet";
import {
  StudioStep,
  type StudioDraft,
} from "@/components/onboarding/StudioStep";
import { WebsiteImportStep } from "@/components/onboarding/WebsiteImportStep";
import {
  clearOnboardingDraft,
  loadOnboardingDraft,
  saveOnboardingDraft,
  toPersistedView,
} from "@/lib/onboarding-draft";
import {
  ensureOnboardingTenant,
  updateTenantStudio,
} from "@/lib/supabase/ensure-tenant";
import { extractZipFromAddress } from "@/lib/address-timezone";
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
} from "@/lib/supabase/profile";
import {
  bulkReplaceServices,
  enrichOnboardingStream,
  getTenantBookLink,
  SignupApiError,
  updateBusinessHours,
  type EnrichProgressEvent,
  type OnboardingEnrichmentResult,
} from "@/lib/http/signup";
import { syncTenantBookSlugFromBrandName } from "@/lib/book-link-slug";
import { getSupabase } from "@/lib/supabase/client";
import { uploadServiceImage } from "@/lib/supabase/service-images";

type View =
  | "loading"
  | "website"
  | "importing"
  | "studio"
  | "hours"
  | "services"
  | "done"
  | "finishing";

type StudioAutofill = Partial<Record<keyof StudioDraft, boolean>>;

function emptyStudio(): StudioDraft {
  return { name: "", location: "", phone: "", zipCode: "", timezone: "" };
}

function buildBookUrl(slug: string): string {
  if (typeof window !== "undefined") {
    return `${window.location.origin}/book/${slug}`;
  }
  return `/book/${slug}`;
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
  const [bookUrl, setBookUrl] = useState<string | null>(null);
  const [importSheetOpen, setImportSheetOpen] = useState(false);

  const sessionUserId = session?.user?.id ?? null;
  const bootstrappedUserRef = useRef<string | null>(null);
  const [draftReady, setDraftReady] = useState(false);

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
      setDraftReady(true);
      setError(
        "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
      );
      return;
    }
    if (!session || !sessionUserId) {
      bootstrappedUserRef.current = null;
      setDraftReady(false);
      router.replace("/auth/login");
      return;
    }

    // Tab focus often refreshes the Supabase session object (TOKEN_REFRESHED).
    // Re-running this bootstrap would wipe in-memory step state back to Web URL.
    if (bootstrappedUserRef.current === sessionUserId) {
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
          clearOnboardingDraft(sessionUserId);
          router.replace("/dashboard");
          return;
        }

        if (next.onboarding_status === "hours_confirmed") {
          clearOnboardingDraft(sessionUserId);
          setView("finishing");
          next = await saveSelectedPlanAndFinish(
            supabase,
            session.user.id,
            "basic",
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
        if (next.onboarding_status === "services_confirmed") {
          setView("hours");
          bootstrappedUserRef.current = sessionUserId;
          setDraftReady(true);
          return;
        }

        const draft = loadOnboardingDraft(sessionUserId);
        if (draft) {
          setWebsiteUrl(draft.websiteUrl);
          setTenantId(draft.tenantId);
          setStudio(draft.studio);
          setStudioAutofill(draft.studioAutofill);
          setServices(draft.services);
          setHours(draft.hours);
          setHoursAutofilled(draft.hoursAutofilled);
          setHoursSourceHint(draft.hoursSourceHint);
          setBookUrl(draft.bookUrl);
          setView(draft.view);
        } else {
          setView("website");
        }
        bootstrappedUserRef.current = sessionUserId;
        setDraftReady(true);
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
        setDraftReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, router, session, sessionUserId, supabase]);

  useEffect(() => {
    if (!draftReady || !sessionUserId) {
      return;
    }
    const persistedView = toPersistedView(view);
    if (!persistedView) {
      return;
    }
    saveOnboardingDraft(sessionUserId, {
      view: persistedView,
      websiteUrl,
      tenantId,
      studio,
      studioAutofill,
      services,
      hours,
      hoursAutofilled,
      hoursSourceHint,
      bookUrl,
    });
  }, [
    bookUrl,
    draftReady,
    hours,
    hoursAutofilled,
    hoursSourceHint,
    services,
    sessionUserId,
    studio,
    studioAutofill,
    tenantId,
    view,
    websiteUrl,
  ]);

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
    const profile = result?.salon_profile;
    const catalog = result?.service_catalog;
    const location =
      places?.formatted_address?.trim() ||
      profile?.address?.trim() ||
      catalog?.address?.trim() ||
      "";
    const zipCode = extractZipFromAddress(location) ?? "";
    const nextStudio: StudioDraft = {
      name:
        places?.name?.trim() ||
        profile?.business_name?.trim() ||
        catalog?.business_name?.trim() ||
        "",
      location,
      phone:
        places?.phone?.trim() ||
        profile?.phone?.trim() ||
        catalog?.phone?.trim() ||
        "",
      zipCode,
      timezone: "",
    };
    setStudio(nextStudio);
    setStudioAutofill({
      name: Boolean(nextStudio.name),
      location: Boolean(nextStudio.location),
      phone: Boolean(nextStudio.phone),
      zipCode: Boolean(zipCode),
    });

    const items = catalog?.items ?? [];
    setServices(items.length > 0 ? catalogToEditable(items) : []);

    const fromPlaces = Boolean(places?.weekday_text?.length);
    const profileHours =
      profile?.business_hours ?? catalog?.business_hours ?? null;
    const fromProfile = Boolean(
      profileHours && Object.keys(profileHours).length > 0,
    );
    const foundHours = fromPlaces || fromProfile;
    setHours(
      hoursFromEnrichment({
        weekdayText: places?.weekday_text,
        profileHours,
      }),
    );
    setHoursAutofilled(foundHours);
    setHoursSourceHint(
      foundHours
        ? fromPlaces
          ? "Auto-filled from Google. Toggle to adjust."
          : "Auto-filled from your website. Toggle to adjust."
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
    setView("importing");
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
      setView("website");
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
    const zipCode = studio.zipCode.trim();
    const timezone = studio.timezone.trim();
    if (!name || !location) {
      setError("Studio name and location are required.");
      return;
    }
    if (!zipCode) {
      setError("Zip code is required.");
      return;
    }
    if (!timezone) {
      setError("Timezone is required.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const id = await ensureTenant();
      await updateTenantStudio(supabase, id, {
        name,
        address: location,
        zipCode,
        timezone,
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
      if (profile?.onboarding_status === "services_confirmed") {
        const next = await saveSelectedPlanAndFinish(
          supabase,
          session.user.id,
          "basic",
        );
        setProfile(next);
        if (sessionUserId) {
          clearOnboardingDraft(sessionUserId);
        }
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
        "basic",
      );
      setProfile(next);

      try {
        const businessName = studio.name.trim();
        const syncedSlug = businessName
          ? await syncTenantBookSlugFromBrandName(
              id,
              session.access_token,
              businessName,
            )
          : null;
        const publicSlug =
          syncedSlug ??
          (await getTenantBookLink(id, session.access_token)).public_slug;
        setBookUrl(buildBookUrl(publicSlug));
      } catch {
        setBookUrl(null);
      }

      setView("done");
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

  function handleHoursSubmit(event: FormEvent) {
    event.preventDefault();
    void handleSaveHours();
  }

  function handleServicesSubmit(event: FormEvent) {
    event.preventDefault();
    void handleSaveServices();
  }

  const isBusy = busy || tenantBusy;

  const handleUploadImage = useCallback(
    async (file: File, serviceKey: string) => {
      if (!supabase || !session) {
        throw new Error("Upload is not available right now.");
      }
      let id = tenantId;
      if (!id) {
        setTenantBusy(true);
        try {
          id = await ensureOnboardingTenant(
            supabase,
            session.user.id,
            session.access_token,
          );
          setTenantId(id);
        } finally {
          setTenantBusy(false);
        }
      }
      return uploadServiceImage(supabase, id, serviceKey, file);
    },
    [supabase, session, tenantId],
  );

  return (
    <OnboardingShell>
      {view === "loading" || view === "finishing" ? (
        <div className="ob-screen">
          <div className="ob-loading-area">
            <div className="ob-spinner" aria-hidden />
            <div className="ob-loading-text">
              {view === "finishing"
                ? "Finishing your setup…"
                : "Loading your onboarding…"}
            </div>
            {error ? <p className="ob-msg ob-msg-error">{error}</p> : null}
          </div>
        </div>
      ) : null}

      {view === "website" ? (
        <WebsiteImportStep
          url={websiteUrl}
          busy={isBusy}
          error={error}
          onUrlChange={setWebsiteUrl}
          onSubmit={() => {
            void handleWebsiteImport();
          }}
          onSkip={handleWebsiteSkip}
        />
      ) : null}

      {view === "importing" ? (
        <OnboardingImportProgress
          busy={busy}
          preparing={enrichPreparing}
          events={enrichEvents}
          result={enrichResult}
        />
      ) : null}

      {view === "studio" ? (
        <StudioStep
          studio={studio}
          autofilled={studioAutofill}
          busy={isBusy}
          error={error}
          onChange={(next) => {
            setStudioAutofill((prev) => ({
              name: Boolean(prev.name && next.name === studio.name),
              location: Boolean(
                prev.location && next.location === studio.location,
              ),
              phone: Boolean(prev.phone && next.phone === studio.phone),
              zipCode: Boolean(prev.zipCode && next.zipCode === studio.zipCode),
              timezone: Boolean(
                prev.timezone && next.timezone === studio.timezone,
              ),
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
        <form className="ob-screen" onSubmit={handleHoursSubmit}>
          <OnboardingStepHeader
            stepIndex={2}
            busy={isBusy}
            onBack={() => {
              setError(null);
              setView("studio");
            }}
          />
          <div className="ob-screen-scroll">
            <h2 className="ob-title">Business hours</h2>
            <p className="ob-sub">
              When are you available for appointments?
            </p>
            {hoursSourceHint ? (
              <div
                className={
                  hoursAutofilled ? "ob-hint is-ok" : "ob-hint"
                }
                style={{ marginBottom: 16, marginTop: 0 }}
              >
                {hoursSourceHint}
              </div>
            ) : null}
            <BusinessHoursEditor
              layout="fields"
              hours={hours}
              busy={isBusy}
              error={error}
              hoursAutofilled={hoursAutofilled}
              onChange={setHours}
              onSubmit={() => {
                void handleSaveHours();
              }}
              onBack={() => undefined}
            />
          </div>
          <div className="ob-actions">
            <button
              type="submit"
              className="ob-btn-primary"
              disabled={isBusy}
            >
              {isBusy ? "Saving…" : "Continue"}
            </button>
          </div>
        </form>
      ) : null}

      {view === "services" ? (
        <>
          <form className="ob-screen" onSubmit={handleServicesSubmit}>
            <OnboardingStepHeader
              stepIndex={3}
              busy={isBusy}
              onBack={() => {
                setError(null);
                setView("hours");
              }}
            />
            <div className="ob-screen-scroll">
              <h2 className="ob-title">Your services</h2>
              <p className="ob-sub">
                Select the services you offer, or add your own.
              </p>
              <ServicesEditor
                layout="fields"
                services={services}
                busy={isBusy}
                error={error}
                onChange={setServices}
                onSubmit={() => {
                  void handleSaveServices();
                }}
                onBack={() => undefined}
                onUploadImage={handleUploadImage}
              />
            </div>
            <div className="ob-actions ob-actions-row">
              <button
                type="button"
                className="ob-btn-secondary"
                disabled={isBusy}
                onClick={() => setImportSheetOpen(true)}
              >
                Import
              </button>
              <button
                type="submit"
                className="ob-btn-primary"
                disabled={isBusy}
              >
                {isBusy ? "Saving…" : "Continue"}
              </button>
            </div>
          </form>
          <ServicesImportSheet
            open={importSheetOpen}
            onClose={() => setImportSheetOpen(false)}
          />
        </>
      ) : null}

      {view === "done" ? (
        <OnboardingDoneStep
          bookUrl={bookUrl}
          onGoDashboard={() => {
            if (sessionUserId) {
              clearOnboardingDraft(sessionUserId);
            }
            router.replace("/dashboard");
          }}
        />
      ) : null}
    </OnboardingShell>
  );
}
