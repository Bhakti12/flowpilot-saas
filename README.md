# FlowPilot SaaS

FlowPilot is a subscription SaaS application where users sign up, select a billing plan, register live websites for scheduled background audits, and review audit reports and AI-generated optimization suggestions on a dashboard.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | React 19, Vite, Tailwind CSS v4 (`@tailwindcss/vite`), Oxlint |
| **Backend** | Node.js, Express 5, Mongoose 9, `dotenv`, `bcrypt`, `swagger-ui-express`, Oxlint, `node --test` |
| **Database** | MongoDB (local MongoDB or MongoDB Atlas M0 free tier) |
| **API Docs** | Dynamic OpenAPI 3.0.3 + Swagger UI (`/api-docs`, `/api-docs.json`) |
| **CI/CD** | GitHub Actions (`.github/workflows/ci.yml`) |

---

## Prerequisites

- **Node.js** v22+ (includes `npm` and `node --test`)
- **MongoDB** (local MongoDB Community Server or a free MongoDB Atlas M0 cluster)
- **Git**

---

## Environment Setup

Do **not** commit your `.env` file. A template is provided at `Backend/.env.example` with placeholder keys.

1. Copy the example environment file:

```bash
# macOS / Linux
cp Backend/.env.example Backend/.env
```

```powershell
# Windows (PowerShell)
Copy-Item Backend/.env.example Backend/.env
```

2. Open `Backend/.env` and replace the placeholders (`PORT`, `MONGODB_URL`, `NODE_ENV`) with your local or deployment values.

---

## How to Start the Application

### 1. Start the Backend

```bash
cd Backend
npm install
npm start
```

- Uses `nodemon index.js` (defined in `Backend/package.json`).
- **Health check**: `GET /health`
- **Swagger UI**: `/api-docs`
- **OpenAPI JSON**: `/api-docs.json`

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
| `users` | `Backend/models/user.model.js` | Account identity, hashed password, role (`user`/`admin`), account disable flag, cached `currentPlan` |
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
   - Storing `tokenHash`, `familyId`, `replacedByTokenHash`, and `revokedAt` enables multi-device sessions, immediate logout revocation, and family-wide revocation if a rotated token is reused.
3. **Idempotent Billing Webhooks (`webhook_events` + `subscriptions`)**
   - Payment providers retry webhook deliveries. A unique index on `{ provider: 1, eventId: 1 }` prevents duplicate state transitions, while `subscriptions` stores the authoritative billing state.
4. **Safe Plan Downgrades (`websites`)**
   - Storing `isActive` and `pausedReason` (`user`, `plan_downgrade`, `admin`) allows downgrading a Business user to Free by pausing excess websites without deleting historical audit data.
   - Indexing `{ isActive: 1, nextRunAt: 1 }` enables fast scheduler polling for due websites.
5. **Crash-Safe, Retryable Background Audits (`audit_runs`)**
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
│   │   ├── error_handler.js             # AppError, 404 handler, global error middleware
│   │   ├── mongodb_connection.js        # Mongoose MongoDB initialization
│   │   ├── response.js                  # Standardized sendSuccess / sendError helpers
│   │   └── swagger.js                   # Dynamic OpenAPI 3.0.3 & Swagger UI setup
│   ├── controllers/
│   ├── middlewares/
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
│   ├── routers/
│   ├── services/
│   ├── tests/
│   │   └── app.test.js                  # Backend unit & schema tests
│   ├── validations/
│   ├── .env.example                     # Safe environment variable template
│   ├── .gitignore
│   ├── index.js                         # Express app & server startup
│   └── package.json
├── Frontend/
│   ├── public/
│   ├── src/
│   │   ├── App.jsx
│   │   ├── index.css                    # Tailwind CSS v4 entry
│   │   └── main.jsx
│   ├── .gitignore
│   ├── .oxlintrc.json
│   ├── index.html
│   ├── package.json
│   └── vite.config.js                   # Vite + React + Tailwind plugin config
└── README.md
```
