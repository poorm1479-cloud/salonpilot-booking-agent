# Booking Agent — Project Logic & Structure Guide

> **Audience:** AI agents and developers onboarding to this repository.  
> **Language:** English only.  
> **Last oriented around:** August 2026 codebase (includes onboarding/SKAE, Twilio SMS/voice, service pricing).

This document explains **what the product is**, **how directories and files map to responsibilities**, and **how the main runtime logics connect**. Prefer this over the root `README.md` for current architecture (the README is partially stale).

---

## 1. Product summary

**Booking Agent** is a multi-tenant conversational booking assistant for salon-style businesses.

| Layer | Tech | Role |
|-------|------|------|
| Backend | FastAPI (Python) | Dialogue pipeline, onboarding APIs, Twilio webhooks, Supabase access |
| Frontend | Next.js 16 + React 19 + Tailwind 4 | Signup, onboarding review, debug console |
| Shared | TypeScript types | Mirrors backend Pydantic enums/schemas for the frontend |
| Database | Supabase (Postgres + Auth + RLS) | Tenants, services, bookings, conversations, RPCs |

**Primary user journeys**

1. **Salon owner onboarding** — search place → enrich catalog (SSE) → create tenant → provision Twilio number → confirm services & hours → unlock booking.
2. **Customer dialogue** — book / cancel / ask price / transfer via **web debug**, **SMS**, or **voice**.
3. **Debug inspection** — authenticated web UI that shows NLU, decision, actions, and state per turn.

---

## 2. Repository layout (top level)

```
booking-agent/
├── backend/                 # FastAPI application + tests
├── frontend/                # Next.js App Router UI
├── shared/types/            # TS types kept in sync with backend schemas
├── supabase/                # Migrations, config, SQL security tests
├── docs/                    # Project documentation (this file)
├── .github/workflows/       # CI: push Supabase migrations on main
└── README.md                # Setup / overview (may lag behind APIs)
```

| Path | Purpose |
|------|---------|
| `backend/` | API server, dialogue core, adapters, DB clients |
| `frontend/` | Owner signup/onboarding UI + `/debug` conversation inspector |
| `shared/types/` | Cross-cutting TypeScript contracts for turn/NLU/decision/action |
| `supabase/` | Schema evolution and RLS/exclusion tests |
| `docs/` | Human/AI documentation |
| `.github/workflows/supabase-migration.yml` | Auto `supabase db push` when migrations change on `main` |

There is **no Docker** setup in this repo.

---

## 3. Runtime entry points

| Surface | Entry | How to run |
|---------|-------|------------|
| HTTP API | `backend/app/main.py` | `uvicorn app.main:app --reload --host 127.0.0.1 --port 8000` |
| Dialogue loop | `backend/app/core/conversation/orchestrator.py` | Called by web_debug + Twilio adapters |
| Decision routing | `backend/app/core/decision_engine/policy/__init__.py` | Stage/intent → next message + actions |
| Signup UI | `frontend/app/signup/page.tsx` | `npm run dev` → `/signup` |
| Onboarding confirm | `frontend/app/onboarding/review/page.tsx` | `/onboarding/review` |
| Debug UI | `frontend/app/debug/page.tsx` | `/debug` |
| DB schema | `supabase/migrations/*.sql` | `supabase db reset` / hosted migrate |

DI / wiring lives in `backend/app/dependencies.py` (session store, NLU, decision engine, actions, repositories, orchestrator).

---

## 4. Backend structure (`backend/`)

```
backend/
├── app/
│   ├── main.py                 # FastAPI app, CORS, router mounts, pgeocode warm-up
│   ├── dependencies.py         # Cached factories for core services
│   ├── api/                    # Non-channel HTTP routes
│   ├── adapters/               # Channel-specific I/O (web debug, Twilio)
│   ├── auth/                   # Supabase JWT + Twilio signature auth
│   ├── core/                   # Dialogue pipeline (NLU, policy, actions, session)
│   ├── db/                     # Supabase repos + external HTTP clients
│   ├── services/               # Onboarding domain (SKAE, AI analyzer, price format)
│   └── schemas/                # Pydantic models + enums
├── tests/                      # Pytest suite
├── requirements.txt
└── .env.example
```

### 4.1 `app/main.py`

- Loads `.env`, creates FastAPI with lifespan (async thread warm-up for pgeocode ZIP→timezone cache).
- CORS: `localhost:3000` / `127.0.0.1:3000`.
- Mounts: health, sessions, tenants, web_debug, twilio.

### 4.2 `app/api/` — HTTP API (owner / session)

| File | Responsibility |
|------|----------------|
| `health.py` | `GET /health` liveness |
| `session.py` | `POST /sessions` — JWT auth, tenant membership, **onboarding gate**, create conversation session |
| `tenants.py` | Signup/onboarding: place search, enrich SSE, create tenant, phone provision, bulk services, business hours |
| `rate_limit.py` | IP sliding-window limits for SerpApi search and enrichment |

### 4.3 `app/adapters/` — Channels

| Path | Responsibility |
|------|----------------|
| `web_debug/router.py` | `POST /debug/turn` — authenticated debug turns |
| `web_debug/mapper.py` | `TurnResult` → debug API response shape |
| `twilio/webhook.py` | SMS + voice webhooks (`/twilio/sms`, `/twilio/voice`, `/gather`, `/process`) |
| `twilio/mapper.py` | `TurnResult` → TwiML (Say / Gather / Dial transfer / Hangup) |
| `twilio/pending_decisions.py` | In-memory store for voice: decide now, execute after "one moment" redirect |

**Voice latency pattern:** gather speech → `prepare_decided_turn` → if DB action needed, speak filler and redirect to `/voice/process` → `execute_decided_turn`. Pure conversational turns execute immediately.

### 4.4 `app/auth/`

| File | Responsibility |
|------|----------------|
| `jwt.py` | Verify Supabase JWTs via JWKS (ES256/RS256) |
| `dependencies.py` | `get_current_auth_user_id` from Bearer token |
| `twilio_signature.py` | Validate Twilio `X-Twilio-Signature` |

### 4.5 `app/core/` — Dialogue pipeline

#### Conversation

| File | Responsibility |
|------|----------------|
| `conversation/orchestrator.py` | **Main loop**: load session → NLU → decide → execute actions → resolve → persist → `TurnResult`. Also exposes prepare/execute split for Twilio voice. |

#### NLU (`core/nlu/`)

| Path | Responsibility |
|------|----------------|
| `extractor.py` | Provider raw → intent/entities → normalized `NluResult` |
| `intent/classifier.py` | Intent classification |
| `entity/extractor.py` | Entity extraction |
| `entity/normalizer.py` | Date/time/phone normalization in tenant timezone |
| `prompts/booking_nlu.py` | LLM prompt for booking NLU |
| `providers/router.py` | Groq → OpenAI → optional mock |
| `providers/groq.py`, `openai.py`, `mock.py` | Concrete providers |
| `providers/base.py`, `exceptions.py`, `llm_utils.py` | Shared provider infra |

#### Decision engine (`core/decision_engine/`)

| Path | Responsibility |
|------|----------------|
| `engine.py` | Thin wrapper: `decide()` / `resolve()` via policy |
| `policy/__init__.py` | `DecisionPolicy` — routes by stage (booking, cancel, phone, slots) |
| `policy/booking_flow.py` | Collect service/date/time/name/phone → search/confirm/create |
| `policy/cancel_flow.py` | Cancel by phone/name/select/confirm |
| `policy/phone_confirmation.py` | Phone confirm branching |
| `policy/slot_selection.py` | Choose among offered slots |
| `policy/shared.py` | Shared helpers / stage↔field mapping |
| `conditions.py` | Predicates + state merge helpers |
| `messages.py` | Assistant copy builders |
| `rules.py` | `ConversationRule` types |

#### Actions (`core/actions/`)

| File | Responsibility |
|------|----------------|
| `executor.py` | Dispatch `ActionEnum` → booking / transfer / conversational stubs |
| `booking.py` | Real side effects via `BookingRepository` (slots, create, cancel, price lookup) |
| `customer.py` | Placeholder customer find/create |
| `transfer.py` | Placeholder / transfer result for human handoff |
| `mock/booking.py` | Legacy/local mock booking store |

#### Session manager (`core/session_manager/`)

| File | Responsibility |
|------|----------------|
| `manager.py` | Create / find / get / save / end sessions |
| `context.py` | `SessionContext` (session_id, tenant_id, turn_index, state) |
| `store.py` | Abstract `SessionStore` |
| `memory_store.py` | In-memory (tests/local) |
| `supabase_store.py` | Durable conversations + `persist_turn` RPC |

#### Core utilities

| File | Responsibility |
|------|----------------|
| `business_hours.py` | Open/close from tenant JSONB (default 9–18) |
| `service_pricing.py` | Pricing helpers for dialogue replies |
| `text_signals.py` | Heuristics for price signals in crawled website text |

### 4.6 `app/db/` — Persistence & external clients

| File | Responsibility |
|------|----------------|
| `supabase_client.py` | Service-role Supabase client |
| `booking_repository.py` | Services, staff, customers, available slots, create/cancel bookings |
| `tenant_repository.py` | Tenants, membership, Twilio number, onboarding flags, services bulk, hours |
| `booking_time.py` | Local ↔ UTC booking windows |
| `tenant_timezone_cache.py` | Cached tenant timezone |
| `timezone_resolver.py` | Lat/lng or ZIP → IANA timezone (timezonefinder + pgeocode) |
| `places_client.py` | Google Places details |
| `serpapi_client.py` | Salon place search (signup) |
| `website_crawler.py` | Discover/fetch/merge website content for onboarding |
| `twilio_number_service.py` | Purchase/configure Twilio numbers + webhook URLs |

### 4.7 `app/services/` — Onboarding domain

| File | Responsibility |
|------|----------------|
| `salon_knowledge_engine.py` | **SKAE**: Places → crawl → AI → SSE enrichment stream |
| `onboarding_enrichment.py` | Re-exports SKAE stream helpers |
| `onboarding_ai_analyzer.py` | Groq/OpenAI service-catalog extraction from place/crawl text |
| `service_price_formatting.py` | Human-readable price strings for voice/chat |

### 4.8 `app/schemas/` — Pydantic contracts

| File | Responsibility |
|------|----------------|
| `state.py` | `BookingState`, `CustomerState`, `StateSnapshot` |
| `turn.py` | `TurnResult`, performance metrics, meta |
| `decision.py` | `DecisionSummary`, `DecisionType` |
| `action.py` | `ActionCommand`, `ActionSummary`, error codes |
| `nlu.py`, `nlu_raw.py` | Normalized NLU / raw LLM shape |
| `message.py` | User/assistant messages |
| `session.py` | Create session request/response |
| `web_debug.py` | Debug turn I/O |
| `onboarding.py` | Enrichment request, catalogs, SSE event union |
| `services.py` | Bulk services + business hours API models |
| `sample_turn.py` | Sample `TurnResult` for manual checks |
| `enums/*.py` | `ActionEnum`, `StageEnum`, `IntentEnum`, `ChannelEnum` (**keep in sync with `shared/types`**) |

---

## 5. Frontend structure (`frontend/`)

**Stack:** Next.js 16.2, React 19, Tailwind 4, `@supabase/supabase-js`.  
**Aliases:** `@/*` → frontend root; `@shared/*` → `../shared/types/*`.

```
frontend/
├── app/
│   ├── layout.tsx              # Root layout
│   ├── globals.css             # Global styles
│   ├── page.tsx                # Default Next.js home (not product UI)
│   ├── signup/page.tsx         # Owner signup + enrichment + phone provision
│   ├── onboarding/review/page.tsx  # Confirm services & business hours
│   └── debug/page.tsx          # Conversation debug console
├── components/
│   ├── EnrichmentProgress.tsx
│   ├── PhoneProvisioningStatus.tsx
│   ├── ConversationViewer/
│   ├── IntentViewer/
│   ├── DecisionViewer/
│   ├── ActionViewer/
│   ├── StateViewer/
│   └── PerformanceViewer/
└── lib/
    ├── api.ts                  # POST /sessions, POST /debug/turn → :8000
    ├── signup-api.ts           # Search, SSE enrich, tenant, services, hours clients
    ├── supabase.ts             # Browser Supabase client
    └── tenant-storage.ts       # localStorage key salon_tenant_id
```

| Path | Purpose |
|------|---------|
| `/signup` | Auth, SerpApi place search, timezone, `POST /tenants`, enrichment SSE, phone poll → link to review |
| `/onboarding/review` | Edit/confirm catalog + hours; bulk save; completes onboarding when both present |
| `/debug` | Tenant ID → create session → chat; inspect NLU/decision/actions/state/metrics |

Frontend env (not tracked as example): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

`frontend/features/` and `frontend/types/` may exist as empty dirs.

---

## 6. Shared types (`shared/types/`)

Mirrored with backend enums/schemas. Comments in code say **keep in sync**.

| File | Contents |
|------|----------|
| `enums/action.ts` | `ActionEnum` values |
| `enums/stage.ts` | Dialogue stages |
| `enums/intent.ts` | Intents (book/cancel/ask/transfer/…) |
| `enums/channel.ts` | `WEB_DEBUG`, `TWILIO`, `CHAT`, `SMS`, `VOICE` |
| `state.ts` | `StateSnapshot`, conversation history |
| `nlu.ts` | `NluResult`, entities |
| `decision.ts` | `DecisionSummary`, `DecisionType` |
| `action.ts` | Commands, summaries, error codes |
| `turn.ts` | `TurnResult`, metrics |
| `message.ts` | Message shapes |

Frontend imports via `@shared/turn`, etc.

---

## 7. Dialogue logic (core product behavior)

### 7.1 Turn pipeline

```
User text
  → SessionManager.load
  → NLUExtractor (intent + entities + normalize)
  → DecisionEngine.decide (DecisionPolicy by stage)
  → ActionExecutor (if ActionCommand needs DB/side effects)
  → DecisionEngine.resolve (merge results into state/message)
  → persist session (memory or Supabase persist_turn)
  → TurnResult { message, nlu, decision, actions, state, metrics }
```

Orchestrator helpers for voice:

- `prepare_decided_turn` — NLU + decide only  
- `execute_decided_turn` — actions + resolve + persist  

### 7.2 Stages (`StageEnum`)

| Stage | Meaning |
|-------|---------|
| `START` | New or idle dialogue |
| `COLLECTING_SERVICE` / `_DATE` / `_TIME` | Slot field collection |
| `SEARCHING_SLOT` | Searching availability |
| `OFFERING_SLOTS` | Presenting options |
| `CONFIRMING` | Confirm before create |
| `CONFIRMING_CANCEL` / `CONFIRM_CANCEL_*` | Cancel flow stages |
| `COMPLETED` | Booking created |
| `CANCELLED` | Booking cancelled / flow aborted |
| `TRANSFERRED` | Handed to human |

### 7.3 Actions (`ActionEnum`)

| Kind | Actions |
|------|---------|
| Prompt-only (ask) | `ASK_SERVICE`, `ASK_DATE`, `ASK_TIME`, `ASK_STAFF`, `ASK_NAME`, `ASK_PHONE`, `CONFIRM_PHONE`, `OFFER_SLOTS`, `CONFIRM_BOOKING` |
| DB / side effects | `SEARCH_SLOTS`, `CREATE_BOOKING`, `FIND_CANCELABLE_BOOKING`, `CANCEL_BOOKING`, `LOOKUP_SERVICE_PRICE` |
| Transfer | `TRANSFER_AGENT` |
| No-op | `NONE` |

### 7.4 Booking happy path (conceptual)

1. Detect book intent → collect **service**.  
2. Collect **date** / **time** (and name/phone as policy requires).  
3. `SEARCH_SLOTS` → offer options → user selects.  
4. Confirm → `CREATE_BOOKING` → `COMPLETED`.  

Cancel path: resolve caller identity → list cancelable bookings → confirm → `CANCEL_BOOKING`.  
Price path: `LOOKUP_SERVICE_PRICE` with formatted reply.  
Transfer: `TRANSFER_AGENT` → Twilio `<Dial>` when a transfer number exists.

### 7.5 Onboarding gate

Sessions for booking (web/SMS/voice) require `tenants.onboarding_completed_at` to be set. That flag is set after the owner saves **services** and **business hours** with content (see RPCs in migration `20250806000013_...`).

---

## 8. Key data flows

### 8.1 Owner signup / onboarding

```mermaid
sequenceDiagram
  participant Owner
  participant FE as Frontend signup/review
  participant Auth as Supabase Auth
  participant API as FastAPI /tenants
  participant Ext as SerpApi/Places/Crawl/LLM/Twilio
  participant DB as Supabase

  Owner->>Auth: Sign up / sign in
  Owner->>API: GET /tenants/search-places
  API->>Ext: SerpApi
  Owner->>API: POST /tenants/enrich-onboarding (SSE)
  API->>Ext: Places + website crawl + AI catalog
  Owner->>API: POST /tenants (JWT)
  API->>DB: create_salon_tenant RPC
  API-->>Ext: Background Twilio number purchase
  Owner->>FE: /onboarding/review
  Owner->>API: POST .../services/bulk
  Owner->>API: PUT .../business-hours
  Note over API,DB: onboarding_completed_at when both done
```

### 8.2 Voice call

```mermaid
sequenceDiagram
  participant Caller
  participant Twilio
  participant API as /twilio/voice*
  participant Orch as Orchestrator
  participant DB as Supabase

  Caller->>Twilio: Dial tenant number
  Twilio->>API: POST /voice (signature)
  API->>DB: Resolve tenant by To; check onboarding
  API->>DB: find_or_create session (CallSid)
  API-->>Twilio: Greeting + Gather
  Twilio->>API: POST /voice/gather (SpeechResult)
  API->>Orch: prepare_decided_turn
  alt Needs DB action
    API-->>Twilio: Filler + redirect /voice/process
    Twilio->>API: POST /voice/process
    API->>Orch: execute_decided_turn
  else Conversational only
    API->>Orch: execute_decided_turn immediately
  end
  API-->>Twilio: TwiML Say (+ Gather / Dial / Hangup)
```

### 8.3 SMS

`POST /twilio/sms` → validate signature → tenant by `To` → session by `From` → `handle_turn` → MessagingResponse (synchronous).

### 8.4 Web debug

1. Browser Supabase JWT.  
2. `POST /sessions` with `tenant_id` (membership + onboarding checks).  
3. `POST /debug/turn` with `{ session_id, text }` → orchestrator on `web_debug` channel → full `TurnResult` for UI viewers.

---

## 9. HTTP API map

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/health` | None | Liveness |
| POST | `/sessions` | JWT | Create conversation session |
| POST | `/debug/turn` | JWT | One web-debug turn |
| GET | `/tenants/search-places` | Auth + rate-limited | SerpApi salon search |
| POST | `/tenants/enrich-onboarding` | Auth + rate-limited | SSE enrichment stream |
| GET | `/tenants/resolve-timezone` | None | ZIP → timezone |
| GET | `/tenants/iana-timezones` | None | List IANA zones |
| POST | `/tenants` | JWT | Create salon tenant (+ async phone) |
| GET | `/tenants/{id}` | JWT + member | Tenant + phone status |
| POST | `/tenants/{id}/provision-phone-number` | JWT + member | Retry Twilio purchase |
| POST | `/tenants/{id}/services/bulk` | JWT + member | Replace services/amenities; may complete onboarding |
| PUT | `/tenants/{id}/business-hours` | JWT + member | Set hours; may complete onboarding |
| POST | `/twilio/sms` | Twilio signature | SMS booking turns |
| POST | `/twilio/voice` | Twilio signature | Call start + greeting |
| POST | `/twilio/voice/gather` | Twilio signature | Speech → decide (+ maybe pending) |
| POST | `/twilio/voice/process` | Twilio signature | Execute pending action, speak result |

---

## 10. Supabase

### 10.1 Migrations (order)

| Migration | Purpose |
|-----------|---------|
| `20250802000001_extensions.sql` | `uuid-ossp`, `btree_gist` |
| `20250802000002_core_tables.sql` | tenants, members, invites, staff, services, customers, bookings, conversations, messages |
| `20250802000003_booking_exclusion.sql` | GiST exclusion: no overlapping held/confirmed bookings per staff |
| `20250802000004_rls_policies.sql` | Tenant-scoped RLS |
| `20250802000005_fix_rls_tenant_members_recursion.sql` | SECURITY DEFINER helpers (avoid RLS recursion) |
| `20250802000006_grant_authenticated_table_access.sql` | GRANTs to `authenticated` |
| `20250802000007_tenant_address_and_create_rpc.sql` | `tenants.address` + `create_salon_tenant` |
| `20250802000008_conversations_turn_index.sql` | `turn_index` + increment RPC |
| `20250802000009_persist_turn_rpc.sql` | Atomic state/stage/turn persist |
| `20250802000010_tenant_google_place_id.sql` | `google_place_id` |
| `20250802000011_twilio_sms.sql` | Unique `twilio_phone_number`; `conversations.external_id` |
| `20250802000012_twilio_voice.sql` | `transfer_phone_number` |
| `20250806000013_services_onboarding_confirm.sql` | Rich service fields, amenities, `onboarding_completed_at`, `replace_tenant_services`, `update_tenant_business_hours` |
| `20250811000022_public_book_rpcs.sql` | Anon-callable SECURITY DEFINER RPCs for public book page/slots/create |

### 10.2 Tests & config

- `supabase/tests/` — RLS, SECURITY DEFINER, exclusion checks  
- `supabase/config.toml` — local Supabase config  
- CI: `.github/workflows/supabase-migration.yml`

Backend uses the **service role** key for owner/Twilio/chat repos. **Public Book** page/slots/create use **`SUPABASE_ANON_KEY`** and call narrow **SECURITY DEFINER** RPCs (`get_public_book_page`, `list_public_book_slots`, `create_public_booking`) so those paths cannot invent cross-tenant rows if app checks fail. Frontend dashboard uses **anon** + user JWT; RLS protects browser/direct table access.

---

## 11. Environment variables

### Backend (`backend/.env.example`)

| Variable | Purpose |
|----------|---------|
| `GROQ_API_KEY` | NLU / onboarding AI (preferred LLM) |
| `OPENAI_API_KEY` | Fallback LLM |
| `SUPABASE_URL` | Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Elevated server Supabase client (non-public book) |
| `SUPABASE_ANON_KEY` | Anon client for Public Book SECURITY DEFINER RPCs |
| `SESSION_STORE_BACKEND` | `memory` \| `supabase` (default `supabase`) |
| `GOOGLE_PLACES_API_KEY` | Place details for enrichment |
| `SERPAPI_API_KEY` | Signup place search |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` | Webhooks + number provisioning |
| `TWILIO_TEST_PHONE_NUMBER` | Optional: reuse a number instead of purchasing |
| `PUBLIC_BASE_URL` | Public API base for Twilio webhook URLs |
| `NLU_MOCK_FALLBACK` | Use mock NLU if LLMs unavailable (default true) |

JWT verification uses JWKS from `SUPABASE_URL` (no shared JWT secret).

### Frontend

| Variable | Purpose |
|----------|---------|
| `NEXT_PUBLIC_SUPABASE_URL` | Browser Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser anon key |

---

## 12. Tests

From `backend/` with venv active:

```bash
pytest
```

Coverage areas (non-exhaustive): orchestrator, decision policy, NLU, Twilio webhooks, onboarding enrichment/AI, tenants API, booking repository, business hours, service pricing/formatting, session auth gates.

When changing dialogue behavior, update matching tests under `backend/tests/` and keep `shared/types` enums aligned with `backend/app/schemas/enums/`.

---

## 13. Mental model for agents working in this repo

1. **Dialogue changes** → start at `orchestrator.py` → `decision_engine/policy/*` → `actions/booking.py` / `messages.py`.  
2. **Channel I/O only** → `adapters/web_debug` or `adapters/twilio` (do not put business rules in adapters).  
3. **Owner onboarding** → `api/tenants.py` + `services/salon_knowledge_engine.py` + frontend `signup` / `onboarding/review`.  
4. **Schema / RLS** → `supabase/migrations` first; then repositories.  
5. **Frontend types** → change Pydantic + `shared/types` together.  
6. **Never commit** `backend/.env` or service-role keys.  
7. Root `README.md` understates current Twilio/onboarding APIs — trust this doc + live routers.

---

## 14. Quick file index (high-signal)

| If you need… | Open… |
|--------------|--------|
| App bootstrap | `backend/app/main.py` |
| DI graph | `backend/app/dependencies.py` |
| Turn orchestration | `backend/app/core/conversation/orchestrator.py` |
| Stage routing | `backend/app/core/decision_engine/policy/__init__.py` |
| Booking DB effects | `backend/app/core/actions/booking.py`, `backend/app/db/booking_repository.py` |
| NLU providers | `backend/app/core/nlu/providers/router.py` |
| Twilio SMS/voice | `backend/app/adapters/twilio/webhook.py` |
| Tenant onboarding API | `backend/app/api/tenants.py` |
| SKAE enrichment | `backend/app/services/salon_knowledge_engine.py` |
| Signup UX | `frontend/app/signup/page.tsx` |
| Confirm catalog/hours | `frontend/app/onboarding/review/page.tsx` |
| Debug console | `frontend/app/debug/page.tsx` |
| Shared turn contract | `shared/types/turn.ts` |
| Latest onboarding schema | `supabase/migrations/20250806000013_services_onboarding_confirm.sql` |

---

*End of guide. Extend this file when adding major surfaces (new channels, billing, staff UI, etc.).*
