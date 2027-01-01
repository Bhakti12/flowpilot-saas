# FlowPilot SaaS

FlowPilot is a subscription SaaS application where users sign up, select a billing plan, register live websites for scheduled background audits, and review audit reports and AI-generated optimization suggestions on a dashboard.

---

## Live Deployment & Test Credentials

- **Live Frontend (Vercel):** https://flowpilot-saas-lime.vercel.app
- **Live Backend (Render):** https://flowpilot-saas-w8zg.onrender.com
- **Swagger API Docs:** https://flowpilot-saas-w8zg.onrender.com/api-docs
- **Architecture & Security Docs:** [DECISIONS.md](DECISIONS.md) | [SECURITY.md](SECURITY.md)

### Working Test Accounts (Zero Setup)

| Role | Email | Password |
| --- | --- | --- |
| **User** (Standard SaaS flow) | `testuser@flowpilot.com` | `FlowPilot@1234` |
| **Admin** (Admin panel at `/admin/users`) | `admin@flowpilot.com` | `Admin@12345` |

*(You can also register a brand-new user account at `/signup`.)*

### Stripe Test Mode Payment Details

On **Billing & Plans** (`/billing`), clicking **Upgrade to Pro** or **Upgrade to Business** opens Stripe Hosted Checkout in **Test Mode**. Use Stripe's official test card:

- **Card Number:** `4242 4242 4242 4242`
- **Expiry:** Any future month/year (e.g. `12/28`)
- **CVC:** Any 3 digits (e.g. `424`)
- **Name / ZIP:** Any test value

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | React 19, React Router, Context API, Vite, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide React, Oxlint |
| **Backend** | Node.js, Express 5, Mongoose 9, `dotenv`, `bcrypt`, `jsonwebtoken`, `cookie-parser`, `cors`, `nodemailer`, `stripe`, `cheerio`, `node-cron`, `swagger-ui-express`, Oxlint, `node --test` |
| **Database** | MongoDB (local MongoDB or MongoDB Atlas M0 free tier) |
| **Billing** | Stripe Test Mode Hosted Checkout + signed Webhook adapter (with HMAC-signed Mock Billing Provider fallback behind the same interface) |
| **Background Jobs** | `node-cron` + MongoDB atomic job locks (`AuditRun` idempotency keys, priority queue, exponential backoff retries) |
| **Website Crawler** | Native `fetch` + `cheerio` + DNS/SSRF validation + optional Google PageSpeed Insights v5 API |
| **AI Suggestions** | Free AI adapter (`OpenRouter`, `Groq`, `Google Gemini`, `Ollama`, or rule-based report analyzer fallback) |
| **API Docs** | Dynamic OpenAPI 3.0.3 + Swagger UI (`/api-docs`, `/api-docs.json`) |
| **CI/CD** | GitHub Actions (`.github/workflows/ci.yml`) |

---

## Prerequisites

- **Node.js** v22+ (includes `npm` and `node --test`)
- **MongoDB** (local MongoDB Community Server or a free MongoDB Atlas M0 cluster)
- **SMTP credentials** (e.g. Gmail App Password, Mailtrap, or Brevo SMTP) for password reset emails
- **Stripe Test Account** (optional — free, no credit card needed for Test Mode; if omitted, FlowPilot automatically uses the built-in HMAC-signed test billing provider)
- **Google PageSpeed Insights API Key** (optional — free API key for live Core Web Vitals; if omitted, FlowPilot uses estimated/mock Core Web Vitals)
- **Free AI API Key / Local Ollama** (optional — OpenRouter, Groq, Google Gemini free tier, or local Ollama; if omitted, FlowPilot uses a deterministic report-based analyzer fallback)
- **Git**

---

## Environment Setup

Do **not** commit `.env` files. Safe placeholder templates are provided at `Backend/.env.example` and `Frontend/.env.example`.

1. Copy the Backend example environment file:

```bash
# macOS / Linux
cp Backend/.env.example Backend/.env
```

```powershell
# Windows (PowerShell)
Copy-Item Backend/.env.example Backend/.env
```

2. Open `Backend/.env` and replace all placeholder values:
   - Server & DB: `PORT`, `MONGODB_URL`, `NODE_ENV`, `CLIENT_URL`
   - Auth & Security: `JWT_ACCESS_SECRET`, `JWT_ACCESS_EXPIRES_IN`, `REFRESH_TOKEN_EXPIRES_DAYS`, `RESET_TOKEN_EXPIRES_MINUTES`, `BCRYPT_SALT_ROUNDS`, `COOKIE_SECURE`
   - Default Admin Bootstrap: `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`
   - SMTP Email: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
   - Billing (Stripe Test Mode or Mock): `BILLING_PROVIDER`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRO_PRICE_ID`, `STRIPE_BUSINESS_PRICE_ID`, `MOCK_BILLING_WEBHOOK_SECRET`
   - Website Audit & Background Worker: `PAGESPEED_API_KEY`, `CRAWLER_USER_AGENT`, `CRAWL_TIMEOUT_MS`, `AUDIT_WORKER_ENABLED`
   - AI Suggestions (Section 3.5): `AI_PROVIDER`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `GROQ_API_KEY`, `GROQ_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`

3. Optionally copy `Frontend/.env.example` to `Frontend/.env` and set `VITE_API_URL` if your backend runs on a custom URL.

### How to Get Stripe Test Mode Keys (Free, No Card Required)

1. Sign up / log in at https://dashboard.stripe.com and ensure **Test mode** is toggled **ON** in the top-right.
2. Go to **Developers → API keys** and copy the **Secret key** (`sk_test_...`) into `STRIPE_SECRET_KEY`.
3. For webhooks:
   - **Local testing with Stripe CLI**: run `stripe listen --events checkout.session.completed,customer.subscription.updated,customer.subscription.deleted,invoice.payment_succeeded,invoice.payment_failed --forward-to http://localhost:5000/api/billing/webhook` (or `--all-snapshot`) and copy the printed `whsec_...` signing secret into `STRIPE_WEBHOOK_SECRET`.
   - **Deployed backend**: add a Webhook endpoint in Stripe Dashboard pointing to `https://<your-backend>/api/billing/webhook` for `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_succeeded`, and `invoice.payment_failed`, then copy its signing secret into `STRIPE_WEBHOOK_SECRET`.
4. `STRIPE_PRO_PRICE_ID` and `STRIPE_BUSINESS_PRICE_ID` are optional—if omitted, FlowPilot creates monthly test prices dynamically via `price_data`.
5. If `STRIPE_SECRET_KEY` is left empty (with `BILLING_PROVIDER=auto` or `mock`), FlowPilot uses the built-in HMAC-signed Mock Billing Provider behind the exact same checkout/webhook state-sync pipeline.

### How to Get Google PageSpeed Insights API Key (Optional, Free)

1. Open Google Cloud Console (`https://console.cloud.google.com`) and create/select a project.
2. Enable **PageSpeed Insights API** (`pagespeedonline.googleapis.com`).
3. Go to **APIs & Services → Credentials → Create credentials → API key** and paste it into `PAGESPEED_API_KEY=` in `Backend/.env`.
4. If left blank, FlowPilot automatically falls back to estimated/mock Core Web Vitals (`source: "mock"`).

### How to Set Up a Free AI Model (Optional, No Paid Key Required)

When `AI_PROVIDER=auto` (default), FlowPilot checks keys in order (`OpenRouter` → `Groq` → `Gemini` → built-in rule-based report analyzer):

- **OpenRouter (free)**: Sign in at `https://openrouter.ai`, go to **Keys → Create Key**, set `OPENROUTER_API_KEY=` and `OPENROUTER_MODEL=meta-llama/llama-3.3-70b-instruct:free`.
- **Groq (free tier)**: Sign in at `https://console.groq.com/keys`, create an API key, set `GROQ_API_KEY=` and `GROQ_MODEL=openai/gpt-oss-20b` (or `openai/gpt-oss-120b`).
- **Google Gemini (free tier)**: Create a key at `https://aistudio.google.com/apikey`, set `GEMINI_API_KEY=` and `GEMINI_MODEL=gemini-2.5-flash`.
- **Ollama (local, zero API key)**: Install Ollama locally, run `ollama pull llama3.2`, set `AI_PROVIDER=ollama` and `OLLAMA_BASE_URL=http://127.0.0.1:11434`.
- **Zero-setup fallback**: If no AI key is provided, FlowPilot analyzes the saved `AuditRun.report` JSON deterministically to produce **SEO**, **Speed**, **Accessibility**, and **Content** recommendations.

---

## How to Start the Application

### 1. Start the Backend

```bash
cd Backend
npm install
npm start
```

- Runs `nodemon index.js` (defined in `Backend/package.json`).
- Automatically connects to MongoDB, ensures a default admin account exists (`Backend/configs/seed_admin.js`) if none is present, and starts the `node-cron` background audit scheduler/worker (`AUDIT_WORKER_ENABLED=true`).

Run Backend lint and tests:

```bash
cd Backend
npm run lint
npm test
```

### 2. Start the Frontend

In a separate terminal:

```bash
cd Frontend
npm install
npm run dev
```

Run Frontend lint and production build:

```bash
cd Frontend
npm run lint
npm run build
```

---

## Swagger & Automatic API Discovery

Swagger is configured in `Backend/configs/swagger.js` using `swagger-ui-express` with a dynamic OpenAPI 3.0.3 spec generator (`buildOpenApiSpec`):

- **Swagger UI**: `GET /api-docs`
- **OpenAPI JSON Spec**: `GET /api-docs.json`

### How Automatic Discovery Works

- Every request to `/api-docs.json` inspects Express 5's `app.router.stack` recursively (including nested `express.Router()` mounts).
- Route paths, HTTP methods, `:param` path parameters (converted to `{param}`), tags inferred from URL segments, JSON request bodies for `POST`/`PUT`/`PATCH`, and standard response schemas (`ApiSuccessResponse`, `ApiErrorResponse`) are generated automatically with **no JSDoc/comment annotations needed**.
- Protected routes (`/api/auth/me`, `/api/auth/logout-all`, `/api/admin/*`, `/api/websites/*`, and protected `/api/billing/*` routes) automatically attach `bearerAuth` so you can click **Authorize** in Swagger UI and supply a Bearer JWT token.

---

## API Endpoints

All endpoints return a standardized JSON envelope from `Backend/configs/response.js`:

- **Success**: `{ "success": true, "statusCode": 200, "message": "...", "data": ..., "meta?": ... }`
- **Error**: `{ "success": false, "statusCode": 400, "message": "...", "errors?": ... }`

### System

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Server health check (`environment`, `uptime`) |
| `GET` | `/api-docs` | Public | Interactive Swagger UI |
| `GET` | `/api-docs.json` | Public | Dynamic OpenAPI 3.0.3 JSON specification |

### Authentication (`/api/auth`)

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/signup` | Public | Register a `user` account; enforces strong password rules (8–128 chars, uppercase, lowercase, number, special char), hashes with `bcrypt`, returns JWT access token, sets HttpOnly `flowpilot_refresh` cookie |
| `POST` | `/api/auth/login` | Public | Authenticate with email & password; rejects disabled accounts (`403`); issues JWT access token + HttpOnly refresh cookie |
| `POST` | `/api/auth/refresh` | Refresh Cookie / Body | Rotates refresh token within its `familyId`; revokes entire token family if token reuse is detected |
| `POST` | `/api/auth/logout` | Cookie / Session | Revokes the active refresh token family and clears the `flowpilot_refresh` cookie |
| `POST` | `/api/auth/logout-all` | Bearer JWT + Active Session | Revokes all active sessions for the authenticated user |
| `POST` | `/api/auth/forgot-password` | Public | Generates a time-limited, single-use reset token and sends a reset link via SMTP (`nodemailer`) |
| `POST` | `/api/auth/reset-password` | Public | Validates single-use token, blocks reusing current or recent passwords (`passwordHistory`), updates `bcrypt` hash, and revokes all active sessions |
| `GET` | `/api/auth/me` | Bearer JWT + Active Session | Returns the authenticated user's profile |

### Subscription Billing (`/api/billing`)

#### Plan Limits (Server-Enforced via `Backend/configs/plans.js` & `Backend/services/plan_enforcement.service.js`)

| Plan | Websites | Shortest Schedule | AI Suggestions | Job Queue Priority |
| --- | --- | --- | --- | --- |
| **Free** (`$0/mo`) | 1 active | Daily | No (audit report only) | `1` |
| **Pro** (`$19/mo`) | 10 active | Hourly | Yes | `5` |
| **Business** (`$49/mo`) | Unlimited | Every 15 min | Yes | `10` (priority) |

#### Downgrade & Upgrade Behaviour

- When a user downgrades (for example, a Business user with 40 active websites moves to Free):
  1. The oldest `N` websites allowed by the new plan remain active (1 for Free, 10 for Pro).
  2. All excess active websites are safely paused (`isActive: false`, `pausedReason: "plan_downgrade"`) without deleting audit history.
  3. Any remaining active website whose `schedule` is faster than the new plan's `shortestSchedule` is automatically clamped down (e.g. `15m`/`hourly` → `daily` on Free).
- If the user later upgrades, websites paused with `pausedReason: "plan_downgrade"` are reactivated up to the new plan's limit.

#### Billing Endpoints

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/billing/plans` | Public | Lists Free, Pro, and Business plan definitions and active gateway provider (`stripe` or `mock`) |
| `GET` | `/api/billing/subscription` | Bearer JWT | Returns current subscription, server plan limits, website usage counts, and recent webhook sync events |
| `POST` | `/api/billing/checkout` | Bearer JWT | Initializes test-mode checkout for `{ "plan": "pro" \| "business" }` (Stripe Hosted Checkout URL or mock checkout session) |
| `POST` | `/api/billing/checkout/verify` | Bearer JWT | Verifies a completed Stripe Checkout `{ "sessionId": "..." }` and syncs subscription state idempotently |
| `POST` | `/api/billing/mock/simulate` | Bearer JWT | Mock-mode helper that signs an HMAC payload and invokes the exact same webhook verification & state-sync pipeline (`payment_success`, `plan_changed`, `cancelled`, `payment_failed`) |
| `POST` | `/api/billing/change-plan` | Bearer JWT | Changes plan (direct downgrade with automatic website pausing/schedule clamping, or starts checkout for upgrades) |
| `POST` | `/api/billing/cancel` | Bearer JWT | Cancels paid subscription (`{ "immediate": false }` schedules end-of-period cancel; `{ "immediate": true }` downgrades to Free immediately) |
| `POST` | `/api/billing/webhook` | Gateway Signature (`stripe-signature` or `x-mock-signature`) | Raw-body webhook receiver that verifies authenticity, deduplicates via `WebhookEvent` `(provider, eventId)`, and syncs `payment_success`, `plan_changed`, `cancelled`, and `payment_failed` |

### Websites & Background Audits (`/api/websites`)

All endpoints require Bearer JWT with an active session. Plan limits (active website count and schedule cadence) are enforced on the server.

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/websites` | Bearer JWT | Lists authenticated user's websites (`isActive`, `pausedReason`, `schedule`, `lastScore`, `lastRunStatus`) and current plan limits |
| `POST` | `/api/websites` | Bearer JWT | Validates URL format, resolves DNS, blocks private/local IPs (SSRF guard), runs a live HTTP reachability test, enforces plan limits, saves website, and queues initial background audit (`201`) |
| `GET` | `/api/websites/:websiteId` | Bearer JWT | Returns website details, run history summary, and latest completed structured audit report |
| `PATCH` | `/api/websites/:websiteId` | Bearer JWT | Updates `name`, `schedule` (server-enforced), or `isActive` toggle (re-enabling enforces active website plan limit) |
| `DELETE` | `/api/websites/:websiteId` | Bearer JWT | Deletes the website and its `AuditRun` history |
| `POST` | `/api/websites/:websiteId/audit` | Bearer JWT | Queues a background audit run (`202 Accepted`) and wakes the worker asynchronously (never crawls inside the request handler) |
| `GET` | `/api/websites/:websiteId/runs` | Bearer JWT | Returns paginated `AuditRun` history for the website (`page`, `limit`) |
| `GET` | `/api/websites/:websiteId/runs/:runId` | Bearer JWT | Returns full `AuditRun` detail including `report` (`overallScore`, `categoryScores`, `siteChecks`, `pagesCrawled`, `coreWebVitals`, `issues`) and `aiSuggestions` |
| `POST` | `/api/websites/:websiteId/runs/:runId/ai-suggestions` | Bearer JWT (Pro / Business) | Generates or retries AI optimization suggestions (`seo`, `speed`, `accessibility`, `content`) from the already-saved `AuditRun.report` |

#### Website Audit, Background Jobs & AI Behaviour

- **Crawl Scope**: Crawls the homepage plus up to **5 internal pages** with request timeouts (`CRAWL_TIMEOUT_MS`), a clear `User-Agent` (`FlowPilotAuditBot/1.0`), and `robots.txt` `Disallow` compliance.
- **Checks & Scoring**: Verifies HTTPS, HTTP status code, response time, HTML size, `<title>`, meta description, `<h1>`/`<h2>` headings, image `alt` text, internal link samples, `robots.txt`, `sitemap.xml`, `schema.org` structured data, and optional PageSpeed Insights Core Web Vitals; computes `performance`, `seo`, `accessibility`, `bestPractices`, and an `overallScore` (`0–100`).
- **AI Suggestions (Section 3.5)**: Runs only after the `AuditRun.report` is saved to MongoDB, sending only the compact structured report JSON (never raw HTML) to produce **SEO**, **Speed**, **Accessibility**, and **Content** updates (skipped on Free plan, enabled on Pro & Business with backoff retries on `429`/transient errors).
- **Idempotency, Priority & Retries**:
  - `node-cron` ticks every 30s (`Backend/services/audit_job.service.js`), creating `AuditRun` records with unique `idempotencyKey` buckets (`${websiteId}:sched:${bucket}`) so crash restarts never duplicate runs.
  - The worker claims queued runs atomically via `findOneAndUpdate` sorted by `{ priority: -1, createdAt: 1 }` (Business = `10`, Pro = `5`, Free = `1`) with a 2-minute `lockUntil` lease for crash recovery.
  - Transient failures (timeouts, `429`, `5xx`, network errors) retry with exponential backoff (`30s * 2^(attempt - 1)`, max 3 attempts); permanent blocks/errors mark the run `failed` with `failureReason` without crashing the worker.

### Dashboard Screens (Frontend, Section 3.6)

- **Auth** (`/login`, `/signup`, `/forgot-password`, `/reset-password`): signup/login, strong password validation checklist, SMTP forgot/reset password.
- **Overview** (`/dashboard`): live summary of role, plan, and monitored websites count.
- **Billing & Plans** (`/billing`): plan comparison, Stripe Test Mode checkout / mock checkout modal, downgrades, cancellations, and webhook history.
- **Websites List** (`/websites`): live URL verification, add website with optimistic UI, inline label edit, schedule edit, active/pause optimistic toggle with rollback, manual audit trigger, and delete.
- **Website Detail** (`/websites/:websiteId`): auto-polling run history, structured audit report scores/checks/CWV/issues/pages crawled, and 4-category AI suggestions (`SEO`, `Speed`, `Accessibility`, `Content`) with regenerate button.
- **Admin Panel** (`/admin/users`): search, role/status filters, pagination, and optimistic enable/disable toggle.

### Admin (`/api/admin`)

Requires Bearer JWT with an active session and `role: "admin"`.

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/admin/users` | Admin | List users with `search`, `role`, `isDisabled`, `page`, and `limit` query filters |
| `PATCH` | `/api/admin/users/:userId/status` | Admin | Enable or disable a user account (`{ "isDisabled": boolean }`); prevents self-disable and revokes all active sessions when disabling |

---

## Database Choice & Why

**Database:** **MongoDB** (accessed via **Mongoose** ODM)

### Why MongoDB Was Chosen

1. **Aligned with the MERN Stack**: Fits the Node.js + Express + React architecture natively with Mongoose schemas, validation, and indexing.
2. **Natural Fit for Audit Reports & AI Suggestions**: Website audits produce nested JSON structures (`overallScore`, `categoryScores`, `siteChecks`, `pagesCrawled` for the homepage plus up to 5 internal pages, `issues[]`, and optional `coreWebVitals`), and AI outputs categorized recommendations (`seo`, `speed`, `accessibility`, `content`). MongoDB stores these structured documents cleanly without rigid relational joins or EAV tables.
3. **Built-In TTL Indexes**: Expired refresh tokens and single-use password reset tokens are purged automatically by MongoDB's background TTL monitor (`expireAfterSeconds: 0`).
4. **Atomic Locks & Idempotency**: Unique compound indexes and atomic `findOneAndUpdate` operations handle webhook deduplication and crash-safe background job locking directly in MongoDB without requiring an extra database at this scale.
5. **Zero-Cost Development & Hosting**: Runs locally for free and deploys cleanly to MongoDB Atlas M0 free tier.

---

## Database Design & Rationale

All Mongoose models live in `Backend/models/`.

### Collections Overview

| Collection | Model File | Purpose |
| --- | --- | --- |
| `users` | `Backend/models/user.model.js` | Account identity, `bcrypt` `passwordHash`, `passwordHistory` (last 5 hashes), role (`user`/`admin`), `isDisabled`, cached `currentPlan` |
| `refresh_tokens` | `Backend/models/refresh_token.model.js` | Hashed JWT refresh tokens, `familyId` rotation tracking, revocation (`revokedAt`), TTL expiry |
| `password_reset_tokens` | `Backend/models/password_reset_token.model.js` | Hashed single-use password reset tokens (`usedAt`) with TTL expiry |
| `subscriptions` | `Backend/models/subscription.model.js` | Active user subscription, gateway `provider`, `plan`, `status`, period end |
| `webhook_events` | `Backend/models/webhook_event.model.js` | Payment gateway webhook log with unique `(provider, eventId)` for idempotency |
| `websites` | `Backend/models/website.model.js` | Verified public website URLs, server-enforced `schedule`, `pausedReason`, `nextRunAt`, cached `lastScore` |
| `audit_runs` | `Backend/models/audit_run.model.js` | Run history, job lock/retry state, embedded structured `report`, and embedded `aiSuggestions` |

### Why This Design

1. **Referencing Unbounded Collections vs. Embedding Bounded Data**
   - `refresh_tokens`, `websites`, and `audit_runs` are **referenced** in separate collections via `userId` / `websiteId` because users can accumulate many sessions, websites, and historical runs over time—preventing MongoDB's 16 MB document limit and avoiding document-level write contention.
   - `report` (homepage + max 5 internal pages) and `aiSuggestions` are **embedded** inside each `audit_runs` document because their size is strictly bounded (no raw HTML is stored) and the website detail screen always fetches run history, the audit report, and AI suggestions together in a single query.
2. **Refresh Token Rotation & Theft Detection (`refresh_tokens`)**
   - Storing `tokenHash`, `familyId`, `replacedByTokenHash`, and `revokedAt` enables multi-device sessions, immediate logout revocation, active session verification during API requests, and family-wide revocation if a rotated token is reused.
3. **Password Reuse Protection (`users.passwordHistory`)**
   - Keeping the last 5 `bcrypt` hashes allows `resetPassword` to reject previously used passwords before consuming the reset token.
4. **Idempotent Billing Webhooks (`webhook_events` + `subscriptions`)**
   - Payment providers retry webhook deliveries. A unique index on `{ provider: 1, eventId: 1 }` prevents duplicate state transitions, while `subscriptions` stores the authoritative billing state.
5. **Safe Plan Downgrades (`websites`)**
   - Storing `isActive` and `pausedReason` (`user`, `plan_downgrade`, `admin`) allows downgrading a Business user to Free by pausing excess websites without deleting historical audit data.
   - Indexing `{ isActive: 1, nextRunAt: 1 }` enables fast scheduler polling for due websites.
6. **Crash-Safe, Retryable Background Audits (`audit_runs`)**
   - `idempotencyKey` (unique index) prevents duplicate audit runs if a worker crashes and restarts for the same schedule window.
   - `lockUntil`, `attemptCount`, `maxAttempts`, `nextRetryAt`, `priority`, and `failureReason` support exponential-backoff retries, Business-plan queue priority, and graceful error recording when a target site is unreachable.

---

## Project Structure

```text
flowpilot-saas/
├── .github/
│   └── workflows/
│       └── ci.yml                       # GitHub Actions CI (lint, test, build)
├── Backend/
│   ├── configs/
│   │   ├── env_config.js                # Centralized frozen env config (dotenv)
│   │   ├── error_handler.js             # AppError, asyncHandler, 404 & global error middleware
│   │   ├── mongodb_connection.js        # Mongoose MongoDB initialization
│   │   ├── plans.js                     # Server-side Free, Pro, Business plan definitions
│   │   ├── response.js                  # Standardized sendSuccess / sendError helpers
│   │   ├── seed_admin.js                # Automatic & CLI admin account seeding
│   │   └── swagger.js                   # Dynamic OpenAPI 3.0.3 & Swagger UI setup
│   ├── controllers/
│   │   ├── admin.controller.js
│   │   ├── auth.controller.js
│   │   ├── billing.controller.js
│   │   └── website.controller.js
│   ├── middlewares/
│   │   └── auth.middleware.js           # authenticate (JWT + active session) & requireRole
│   ├── models/
│   │   ├── audit_run.model.js
│   │   ├── index.js
│   │   ├── password_reset_token.model.js
│   │   ├── refresh_token.model.js
│   │   ├── subscription.model.js
│   │   ├── user.model.js
│   │   ├── webhook_event.model.js
│   │   └── website.model.js
│   ├── repositories/
│   │   ├── auth_token.repository.js
│   │   ├── billing.repository.js
│   │   ├── user.repository.js
│   │   └── website.repository.js
│   ├── routers/
│   │   ├── admin.router.js
│   │   ├── auth.router.js
│   │   ├── billing.router.js
│   │   └── website.router.js
│   ├── services/
│   │   ├── admin.service.js
│   │   ├── ai_suggestions.service.js    # OpenRouter/Groq/Gemini/Ollama & rule-based AI analyzer
│   │   ├── audit_job.service.js         # node-cron scheduler, priority queue, retry & lock worker
│   │   ├── auth.service.js
│   │   ├── billing.service.js
│   │   ├── email.service.js             # Nodemailer SMTP password reset delivery
│   │   ├── payment_gateway.service.js   # Stripe Test Mode & HMAC Mock gateway interface
│   │   ├── plan_enforcement.service.js  # Plan limits, schedule & downgrade enforcement
│   │   ├── token.service.js
│   │   ├── url_verifier.service.js      # URL format, DNS, SSRF & live HTTP reachability checks
│   │   ├── website.service.js
│   │   └── website_crawler.service.js   # robots.txt, cheerio crawl, scoring & PageSpeed CWV
│   ├── tests/
│   │   ├── app.test.js                  # Config, error handler, Swagger & schema tests
│   │   ├── auth.test.js                 # Auth, rotation, RBAC & admin unit tests
│   │   ├── billing.test.js              # Billing limits, downgrade & webhook unit tests
│   │   └── websites.test.js             # URL verification, crawl, scoring & worker tests
│   │   └── ai_suggestions.test.js       # AI suggestion & plan gating unit tests
│   ├── validations/
│   │   ├── auth.validation.js           # Request & strong password validation
│   │   ├── billing.validation.js        # Billing & checkout input validation
│   │   └── website.validation.js        # Website & audit run input validation
│   ├── .env.example                     # Safe environment variable template
│   ├── .gitignore
│   ├── index.js                         # Express app, raw webhook, scheduler & server startup
│   └── package.json
├── Frontend/
│   ├── public/
│   ├── src/
│   │   ├── components/
│   │   │   └── ErrorBoundary.jsx        # Global React error recovery boundary
│   │   ├── features/
│   │   │   ├── admin/
│   │   │   │   └── components/
│   │   │   │       └── AdminUsersPanel.jsx
│   │   │   ├── auth/
│   │   │   │   ├── components/
│   │   │   │   │   ├── AuthLayout.jsx
│   │   │   │   │   ├── ForgotPasswordForm.jsx
│   │   │   │   │   ├── LoginForm.jsx
│   │   │   │   │   ├── ProtectedRoute.jsx
│   │   │   │   │   ├── ResetPasswordForm.jsx
│   │   │   │   │   └── SignupForm.jsx
│   │   │   │   ├── context/
│   │   │   │   │   ├── AuthContext.jsx
│   │   │   │   │   └── useAuth.js
│   │   │   │   └── utils/
│   │   │   │       └── passwordValidation.js
│   │   │   ├── billing/
│   │   │   │   └── components/
│   │   │   │       └── BillingPlansPage.jsx
│   │   │   ├── dashboard/
│   │   │   │   └── components/
│   │   │   │       ├── AppShell.jsx
│   │   │   │       └── UserOverview.jsx
│   │   │   └── websites/
│   │   │       └── components/
│   │   │           ├── WebsiteDetailPage.jsx
│   │   │           └── WebsitesListPage.jsx
│   │   ├── services/
│   │   │   ├── admin.service.js
│   │   │   ├── apiClient.js             # Fetch wrapper with timeout & auto token refresh
│   │   │   ├── auth.service.js
│   │   │   ├── billing.service.js
│   │   │   └── websites.service.js
│   │   ├── App.jsx
│   │   ├── index.css                    # Tailwind CSS v4 entry
│   │   └── main.jsx
│   ├── .env.example                     # Safe frontend env template
│   ├── .gitignore
│   ├── .oxlintrc.json
│   ├── index.html
│   ├── package.json
│   └── vite.config.js                   # Vite + React + Tailwind plugin config
│   └── vercel.json                      # Vercel SPA rewrite rules
├── DECISIONS.md                         # Architecture, trade-offs, scoring & scaling doc
├── SECURITY.md                          # Security measures & known gaps
└── README.md
```
