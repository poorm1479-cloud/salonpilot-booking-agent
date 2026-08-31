# Railway Auto-Deploy Guide

How to configure Railway so every GitHub `push` triggers an automatic build and deploy.

**Target repository:** [poorm1479-cloud/salonpilot-booking-agent](https://github.com/poorm1479-cloud/salonpilot-booking-agent)

---

## 1. Architecture

This project deploys as **two Railway services** from **one GitHub repository**.

| Railway service | Role | Root Directory | Build method |
|-----------------|------|----------------|--------------|
| **API** | FastAPI backend | `backend` | Nixpacks (`backend/railway.toml`) |
| **Web** | Next.js frontend | *(empty — repo root)* | Dockerfile (`Dockerfile.web`, `railway.toml`) |

> **Do not set the Web service Root Directory to `frontend`.**  
> The build syncs types from `shared/`, so the Web image must be built from the **repo root** via `Dockerfile.web`.

The database runs on **hosted Supabase**, not on Railway.

---

## 2. Prerequisites

- [Railway](https://railway.app) account
- GitHub repo access (Railway GitHub App installed)
- Supabase project URL and keys (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`)
- (Optional) Groq / OpenAI API keys — for NLU
- (Optional) Twilio, Resend, Google Places, SerpApi keys — if you use those features

---

## 3. Create a Railway Project and Connect GitHub

### 3.1 Create the project

1. [Railway dashboard](https://railway.app/dashboard) → **New Project**
2. Choose **Deploy from GitHub repo**
3. Connect `poorm1479-cloud/salonpilot-booking-agent`
4. **Approve** the Railway GitHub App when prompted

After this, every push to `main` triggers an automatic deploy.

### 3.2 Verify auto-deploy settings

For each service → **Settings** → **Source**:

| Setting | Recommended value |
|---------|-------------------|
| Repository | `salonpilot-booking-agent` |
| Branch | `main` |
| Wait for CI | Enable only if you use GitHub Actions |

---

## 4. API Service (FastAPI)

### 4.1 Add the service

1. In the project, **+ New** → **GitHub Repo** → select the same repository
2. Rename the service to **API** (or similar)

### 4.2 Root Directory

**Settings** → **General** → **Root Directory**:

```
backend
```

This applies `backend/railway.toml` from the repo:

```toml
# backend/railway.toml (reference)
[build]
builder = "NIXPACKS"
buildCommand = "pip install -r requirements.txt"

[deploy]
startCommand = "uvicorn app.main:app --host 0.0.0.0 --port $PORT"
healthcheckPath = "/health"
```

### 4.3 API environment variables

Set these in the **Variables** tab (see `backend/.env.example`).

#### Required

| Variable | Description |
|----------|-------------|
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only service role key (**never expose in the frontend**) |
| `SUPABASE_ANON_KEY` | Anon key for Public Book RPCs |
| `SESSION_STORE_BACKEND` | `supabase` (recommended for production) |
| `CORS_ORIGINS` | Web service public URL(s), comma-separated, no trailing slash |
| `PUBLIC_BASE_URL` | API public URL (Twilio webhooks, etc.), no trailing slash |
| `TRUSTED_PROXY_COUNT` | `1` (Railway edge proxy is one hop) |

#### NLU (at least one recommended)

| Variable | Description |
|----------|-------------|
| `GROQ_API_KEY` | Groq NLU |
| `OPENAI_API_KEY` | OpenAI NLU |
| `NLU_MOCK_FALLBACK` | Production: set to `false` once LLM keys are configured |

#### Optional (feature-specific)

| Variable | Description |
|----------|-------------|
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` | SMS / voice inbound |
| `RESEND_API_KEY` / `EMAIL_FROM` | Booking confirmation emails |
| `GOOGLE_PLACES_API_KEY` | Onboarding place search |
| `SERPAPI_API_KEY` | Signup salon search |

### 4.4 API public URL

**Settings** → **Networking** → **Generate Domain**

Example: `https://salonpilot-booking-agent-api.up.railway.app`

Save the URL and wire it up:

- `PUBLIC_BASE_URL` = API URL
- Web service `NEXT_PUBLIC_API_BASE_URL` = API URL

---

## 5. Web Service (Next.js)

### 5.1 Add the service

1. In the same project, **+ New** → **GitHub Repo** → same repository
2. Rename the service to **Web** (or similar)

### 5.2 Root Directory

**Settings** → **General** → **Root Directory:**

```
(leave empty)
```

This uses the repo-root `railway.toml` and `Dockerfile.web`:

```toml
# railway.toml (repo root, reference)
[build]
builder = "DOCKERFILE"
dockerfilePath = "Dockerfile.web"

[deploy]
healthcheckPath = "/"
```

### 5.3 Web environment variables

**Variables** tab (see `frontend/.env.example`):

| Variable | Description |
|----------|-------------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase URL (same as API) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key (safe to expose) |
| `NEXT_PUBLIC_API_BASE_URL` | API Railway URL, no trailing slash |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | (Optional) Maps Autocomplete |

> `NEXT_PUBLIC_*` variables are baked in at **build time**. Changing them requires a **redeploy**.

### 5.4 Web public URL

**Settings** → **Networking** → **Generate Domain**

Example: `https://salonpilot-booking-agent-web.up.railway.app`

Then add this URL to the API service `CORS_ORIGINS`:

```
CORS_ORIGINS=https://salonpilot-booking-agent-web.up.railway.app
```

To allow local dev as well:

```
CORS_ORIGINS=https://salonpilot-booking-agent-web.up.railway.app,http://localhost:3000,http://127.0.0.1:3000
```

---

## 6. First-Time Deploy Order

Recommended sequence:

1. Create **API** service → set env vars → generate domain
2. Create **Web** service → set `NEXT_PUBLIC_API_BASE_URL` to the API URL → generate domain
3. Update API `CORS_ORIGINS` and `PUBLIC_BASE_URL` to final URLs
4. **Redeploy** both services so env changes take effect

### Health checks

| Service | URL | Expected |
|---------|-----|----------|
| API | `https://<api-domain>/health` | `{"status":"ok"}` |
| Web | `https://<web-domain>/` | Landing page returns 200 |

---

## 7. Git Push → Auto Deploy

Once configured, every push deploys automatically:

```bash
git add .
git commit -m "your message"
git push origin main
```

### How it works

1. Push to GitHub `main`
2. Railway receives a webhook and detects the change
3. **API** (`backend/`) and **Web** (repo root) each build and deploy
4. Traffic switches after health checks pass

### Check deploy status

- Railway dashboard → each service → **Deployments**
- On failure, inspect **Build Logs** and **Deploy Logs**

### Deploy only one service

Railway often rebuilds only services tied to changed paths, but a single commit can still trigger both. To redeploy one service manually: open that service → **Deployments** → **Redeploy**.

---

## 8. Supabase Migrations

Database schema lives in `supabase/migrations/`. Apply it to Supabase before or after Railway deploy:

```bash
# Supabase CLI (local)
supabase link --project-ref <your-project-ref>
supabase db push
```

Or run migration SQL in the Supabase dashboard SQL Editor.

---

## 9. Troubleshooting

### Web build fails — `shared` related

- Confirm Root Directory is **not** set to `frontend`
- Confirm the build uses repo-root `Dockerfile.web`

### API CORS errors

- Ensure `CORS_ORIGINS` includes the Web **exact origin** (protocol + domain + port if any)
- Do not include a trailing slash (`/`)

### Web cannot reach the API

- Confirm `NEXT_PUBLIC_API_BASE_URL` points to the API Railway URL
- Confirm the Web service was **redeployed** after changing variables

### API health check fails

- Verify `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set
- Check Deploy Logs for `uvicorn` startup errors

### Twilio webhooks

- Confirm `PUBLIC_BASE_URL` is the API public URL
- Confirm Twilio console webhook URLs match paths under `PUBLIC_BASE_URL`

---

## 10. Related Files

| File | Purpose |
|------|---------|
| `railway.toml` | Web service (repo root, Dockerfile build) |
| `Dockerfile.web` | Next.js production image |
| `backend/railway.toml` | API service (Nixpacks) |
| `frontend/railway.toml` | Only when Root Directory = `frontend` (not used in this guide) |
| `backend/.env.example` | API env var template |
| `frontend/.env.example` | Web env var template |

---

## 11. Checklist

- [ ] GitHub repo connected to Railway project
- [ ] API service — Root Directory: `backend`
- [ ] Web service — Root Directory: *(empty)*
- [ ] Supabase env vars set (API + Web)
- [ ] Public domains generated for API and Web
- [ ] `CORS_ORIGINS`, `PUBLIC_BASE_URL`, `NEXT_PUBLIC_API_BASE_URL` wired together
- [ ] `TRUSTED_PROXY_COUNT=1` on API
- [ ] Supabase migrations applied
- [ ] `git push origin main` succeeds and both services show successful Deployments
