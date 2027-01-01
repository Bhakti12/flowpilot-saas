# Architecture & Engineering Decisions (`DECISIONS.md`)

This document explains what was built vs. scoped down, stack choices, scoring logic, core architectural mechanisms (idempotency, token rotation, webhook sync), trade-offs, and how the system scales to 10,000 users.

---

## 1. What Was Built vs. Skipped

### Built
- **Authentication & RBAC (`3.1`)**: Email/password signup & login with `bcrypt` hashing, strong password complexity enforcement (`8–128` chars, uppercase, lowercase, number, special char), password history (`passwordHistory` last 5 hashes) preventing reuse on reset, short-lived JWT access tokens + server-verified active sessions, HttpOnly rotating refresh tokens with reuse detection, single-use time-limited password reset tokens sent via real SMTP (`nodemailer`), and an Admin Panel (`/admin/users`) to search/filter users and enable/disable accounts.
- **Subscription Billing (`3.2`)**: Free, Pro, and Business tiers with server-side enforcement (`Backend/configs/plans.js` & `plan_enforcement.service.js`), real Stripe Test Mode Hosted Checkout + signed webhook handling (`express.raw` + `stripe.webhooks.constructEvent`), an HMAC-signed Mock Billing Provider behind the same interface (`payment_gateway.service.js`), idempotent `WebhookEvent` deduplication, and downgrade protection (pausing excess websites and clamping schedule intervals).
- **Website Audit & Background Jobs (`3.3`, `3.4`)**: Format/DNS/SSRF validation + live HTTP reachability test before saving URLs; `cheerio` crawler covering homepage + up to 5 internal pages while respecting `robots.txt` and timeouts; checks for HTTPS, status code, response time, page size, title, meta description, `<h1>`/`<h2>`, image `alt` text, internal links, `robots.txt`, `sitemap.xml`, `schema.org` structured data, and optional PageSpeed Insights Core Web Vitals; `node-cron` + MongoDB atomic job queue with `idempotencyKey`, `lockUntil` crash recovery, Business-plan priority (`10` > `5` > `1`), and exponential backoff retries on transient errors.
- **AI Suggestions (`3.5`)**: Analyzes only the compact saved `AuditRun.report` JSON (never raw HTML) to generate **SEO**, **Speed**, **Accessibility**, and **Content** recommendations using free AI providers (`OpenRouter`, `Groq`, `Google Gemini`, `Ollama`) or a deterministic report-analyzer fallback (`ai_suggestions.service.js`).
- **Dashboard & Tooling (`3.6`, `4`)**: Feature-based React + Tailwind UI (responsive down to mobile, optimistic UI on create & toggle, loading/empty/error states), dynamic OpenAPI 3.0.3 Swagger UI (`/api-docs`), GitHub Actions CI (lint, unit tests, frontend build), and live Vercel + Render + MongoDB Atlas M0 deployment.

### Skipped / Scoped Down (and Why)
- **Headless Browser (Puppeteer/Playwright) Rendering**: Skipped in favor of `fetch` + `cheerio` so the crawler uses minimal memory (~30–50 MB) and runs reliably inside Render's 512 MB free tier without Chromium cold-start timeouts.
- **Separate Redis + BullMQ Worker Cluster**: Skipped in favor of `node-cron` + MongoDB atomic `findOneAndUpdate` job claims so the entire backend runs on a single free Render Web Service + MongoDB Atlas M0 without maintaining an external Redis instance.
- **Email Verification on Initial Signup**: Skipped to keep reviewer onboarding zero-friction while keeping real SMTP active for forgot/reset password flows.

---

## 2. Changes from the Preferred Stack & Mocked/Optional Services

| Area | Preferred Stack (PDF) | Choice Made | Why & Trade-off |
| --- | --- | --- | --- |
| **Frontend** | React / Next.js (App Router preferred) + Tailwind | **React 19 + Vite + React Router + Context API + Tailwind CSS v4** | Cleanly separates the SPA (hosted on Vercel) from the persistent Express API + background worker (hosted on Render). **Trade-off:** no SSR on `/login` or `/signup`, which are private app screens anyway. |
| **Background Jobs** | `node-cron` / Agenda (Mongo only) or BullMQ + Redis | **`node-cron` + MongoDB `AuditRun` atomic locks** | Zero extra infrastructure (no Redis needed) while still supporting priority sorting, idempotency keys, crash-recovery leases, and backoff retries. **Trade-off:** polling every 30s adds slight latency vs. push-based Redis streams. |
| **PageSpeed Insights** | Optional (free API key) or mock | **Google PageSpeed Insights v5 API with deterministic fallback** | Uses live Google Lighthouse CWV when `PAGESPEED_API_KEY` is set; otherwise computes deterministic estimates (`source: "mock"`) from real homepage timing so reports always include CWV metrics. |
| **AI Model** | OpenRouter, Gemini, Groq, or Ollama (free) | **Unified adapter (`OpenRouter`, `Groq`, `Gemini`, `Ollama`) + rule-based report analyzer fallback** | Allows swapping free AI keys via `.env` without code changes, and prevents rate-limit outages from breaking Pro/Business reports. **Trade-off:** fallback recommendations are template-driven rather than generative prose. |
| **Billing Gateway** | Any gateway in test mode or clean mock | **Stripe Test Mode Hosted Checkout + HMAC Mock fallback** | Live deployment runs real **Stripe Test Mode** (`sk_test_...` + `whsec_...`). When Stripe keys are absent locally, the mock provider exercises the exact same HMAC-verified webhook pipeline. |

---

## 3. Audit Scoring Logic (`Backend/services/website_crawler.service.js`)

Each category starts at **100** and is clamped to `[0, 100]`:
- **Best Practices**: `-35` if not HTTPS; `-15` per crawled internal page returning `>= 400`.
- **SEO**: `-15` if not HTTPS; `-10` each if `robots.txt`, `sitemap.xml`, or `schema.org` structured data is missing; `-12` per page missing `<title>`; `-8` per page missing `<meta name="description">`; `-8` per page missing `<h1>`.
- **Performance**: `-25` if homepage response time `> 1500ms` (or `-12` if `> 800ms`); `-15` if homepage HTML `> 1.5 MB`. When live PageSpeed Insights data is returned, `performance` is averaged with Lighthouse's performance score.
- **Accessibility**: `-8` per page missing `<h1>`; `-4` per page with multiple `<h1>` tags; `-4` per missing image `alt` attribute (capped at `-20` per page).
- **Overall Score**: Rounded arithmetic mean of `(performance + seo + accessibility + bestPractices) / 4`.

---

## 4. Three Hardest Engineering Trade-Offs

1. **In-Process `node-cron` + Mongo Locks vs. Dedicated Worker Service + Redis**
   - Running the scheduler inside the Express process (`Backend/index.js`) keeps deployment free and simple on Render, at the cost of sharing event-loop CPU/memory with HTTP requests and sleeping after 15 minutes of Render free-tier inactivity. Separating into a dedicated worker + BullMQ/Redis is isolated cleanly behind `audit_job.service.js`.
2. **`fetch` + `cheerio` vs. Headless Browser Crawling**
   - Static HTML parsing is 10–20× faster and avoids Chromium OOM crashes on 512 MB RAM, at the trade-off of not executing client-side JavaScript on pure CSR SPAs.
3. **In-Memory JWT Access Token + HttpOnly Cross-Origin Refresh Cookie vs. `localStorage` Tokens**
   - Keeping the JWT access token strictly in React memory (`AuthContext`) and the refresh token in an `HttpOnly; SameSite=None; Secure` cookie eliminates XSS token theft and enables instant session revocation (`authenticate` checks active `RefreshToken` sessions in MongoDB). **Trade-off:** requires careful CORS + cookie-attribute coordination between Vercel and Render.

---

## 5. How Idempotency, Token Rotation & Webhook Sync Work

### Background Job Idempotency (`audit_job.service.js` + `website.repository.js`)
- Every scheduled run computes a deterministic time-bucket key: `idempotencyKey = "${websiteId}:sched:${bucket}"` (e.g. `2027-01-01T09` for hourly, `2027-01-01T09:15` for 15m). A unique index on `AuditRun.idempotencyKey` rejects duplicate inserts (`E11000`).
- Workers claim jobs atomically with `AuditRun.findOneAndUpdate` sorted by `{ priority: -1, createdAt: 1 }`, setting `status: "running"` and a 2-minute `lockUntil` lease. If a worker crashes mid-crawl, another tick reclaims the expired lease and finishes the same `AuditRun` without creating duplicates.

### Refresh Token Rotation & Session Binding (`auth.service.js` + `auth.middleware.js`)
- Login/signup creates a session `familyId` and stores `SHA-256(refreshToken)` in `refresh_tokens`. The signed JWT access token (`15m`) embeds `{ sub, role, sessionId: familyId }`.
- `POST /api/auth/refresh` verifies the incoming refresh cookie, marks the old token `revokedAt = now` + `replacedByTokenHash`, and issues a new token in the same `familyId`. If a previously revoked refresh token is presented again (replay/theft), the entire `familyId` is revoked immediately.
- `authenticate` verifies both the JWT signature and that `RefreshToken.exists({ userId, familyId, revokedAt: null })` is true, so logout or admin disablement terminates access immediately.

### Webhook Sync & Downgrades (`billing.service.js` + `plan_enforcement.service.js`)
- `/api/billing/webhook` uses `express.raw({ type: 'application/json' })` before `express.json()` so `stripe.webhooks.constructEvent` (or `crypto.timingSafeEqual` for mock HMAC) verifies exact raw request bytes.
- Every incoming event is inserted into `webhook_events` with a unique compound index `{ provider: 1, eventId: 1 }`; duplicate deliveries (`E11000`) return `200` `{ duplicate: true }` without re-running state changes.
- On `payment_success`, `plan_changed`, or `cancelled`, `applyPlanTransition` updates `User.currentPlan`, pauses excess active websites (`pausedReason: "plan_downgrade"`) when downgrading (e.g., 40 websites → 1 active on Free), and clamps active schedules down to the new plan's `shortestSchedule`.

---

## 6. Scaling to 10,000 Users & First Bottleneck

- **Load profile at 10k users**: Suppose 20% are Pro/Business (~2,000 users) averaging 5 websites on 15m/hourly schedules → ~200,000–400,000 crawls/day (1.2M–2.4M HTTP page fetches/day including up to 5 internal pages each).
- **First bottleneck**: **Outbound crawl I/O + single-process worker concurrency & MongoDB write/index IOPS on `audit_runs`** (each `AuditRun` does multiple status updates and embeds `pagesCrawled` + `issues`), closely followed by **free-tier AI & PageSpeed API rate limits**.
- **Scaling plan**:
  1. Move `audit_job.service.js` into horizontally scaled stateless worker containers backed by **Redis + BullMQ** (separate priority queues for Business vs. Pro/Free).
  2. Enforce per-domain crawl concurrency limits and circuit breakers for unresponsive domains.
  3. Upgrade MongoDB Atlas from M0 to a dedicated cluster (M10+), keep only the latest 30–90 days of `audit_runs` hot (archive or TTL-expire older full reports), and project list queries away from large embedded arrays.
  4. Batch/cache AI prompts or run a dedicated LLM inference pool with token-bucket rate limiting.
