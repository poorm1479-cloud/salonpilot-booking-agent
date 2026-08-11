# Booking Agent

Conversational booking assistant for salon-style businesses. A FastAPI backend runs the dialogue pipeline (NLU → decision engine → actions), a Next.js app provides a web debug console, and Supabase holds multi-tenant booking data with row-level security.

## Repository layout

| Path | Role |
|------|------|
| `backend/` | FastAPI service: sessions, conversation orchestration, NLU providers, booking actions |
| `frontend/` | Next.js UI; `/debug` sends turns to the backend and inspects state, NLU, decisions, and actions |
| `shared/types/` | TypeScript types shared with the frontend (aligned with backend schemas) |
| `supabase/` | Local Supabase config, SQL migrations, and RLS/exclusion tests |

## How a turn works

1. Client creates a session (`POST /sessions`) with a `tenant_id`.
2. User text is sent to `POST /debug/turn` (web debug channel) or future channel adapters (e.g. Twilio stubs under `backend/app/adapters/twilio/`).
3. **NLU** extracts intent and entities (rule-based path and/or Groq/OpenAI LLM providers, with mock fallback).
4. **Decision engine** chooses the next stage, message, and actions from policy rules.
5. **Action executor** runs booking/customer/transfer handlers (mock booking store for local dev).
6. Updated session state and a structured turn result are returned to the client.

## Prerequisites

- Python 3.11+ (recommended)
- Node.js 20+
- [Supabase CLI](https://supabase.com/docs/guides/cli) (for local database)
- Optional: Groq and/or OpenAI API keys for LLM-based NLU

## Backend setup

```bash
cd backend
python -m venv venv
# Windows: venv\Scripts\activate
# macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
```

Copy environment template and fill in values:

```bash
cp .env.example .env
```

| Variable | Description |
|----------|-------------|
| `GROQ_API_KEY` | Groq API key for NLU (optional if using OpenAI or mock) |
| `OPENAI_API_KEY` | OpenAI API key for NLU (optional) |
| `SUPABASE_URL` | Supabase project URL (required for DB-backed features) |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key for elevated server-side Supabase access |
| `SUPABASE_ANON_KEY` | Anon key for Public Book RPCs (required for `/public/book` page/slots/create) |
| `NLU_MOCK_FALLBACK` | When `true` (default), uses mock NLU if LLM providers are unavailable |

Run the API (default port **8000**):

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Check health: `GET http://127.0.0.1:8000/health`

### Main HTTP endpoints

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/health` | Liveness check |
| `POST` | `/sessions` | Create in-memory conversation session |
| `POST` | `/debug/turn` | Process one user message on the web debug channel |

CORS is enabled for `http://localhost:3000` and `http://127.0.0.1:3000`.

## Frontend setup

```bash
cd frontend
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Use [http://localhost:3000/debug](http://localhost:3000/debug) to chat against the backend at `http://127.0.0.1:8000` (see `frontend/lib/api.ts`).

## Supabase (local)

From the repo root:

```bash
supabase start
supabase db reset   # applies migrations under supabase/migrations/
```

Migrations define tenants, staff, services, customers, bookings, RLS policies, and booking time exclusion constraints. SQL checks live under `supabase/tests/`.

Point `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `backend/.env` at your local or hosted Supabase instance after `supabase status`.

## Tests

From `backend/` with the virtualenv active:

```bash
pip install -r requirements.txt -r requirements-dev.txt
pytest
```

Integration tests marked `@integration` are skipped unless `SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY` are set (CI intentionally omits them).

## Security notes

- Never commit `backend/.env`; only `.env.example` is tracked.
- The service role key must stay on the server; do not expose it in the frontend.
- Production deployments should restrict CORS, authenticate tenants, and replace in-memory sessions with a durable store when ready.

## License

Add a license file if you plan to open-source or distribute this project.
