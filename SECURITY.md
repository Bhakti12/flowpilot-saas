# Security Measures & Known Gaps (`SECURITY.md`)

---

## 1. Security Measures Implemented

### Authentication, Passwords & Sessions
- **Password Hashing**: Passwords are hashed using `bcrypt` (`saltRounds = 10` configurable via `.env`); `passwordHash` and `passwordHistory` have `select: false` on the Mongoose schema and are never returned by APIs.
- **Strong Password Policy**: Enforced on both Backend (`Backend/validations/auth.validation.js`) and Frontend (`8–128` characters, uppercase, lowercase, digit, special character).
- **Password Reuse Prevention**: `users.passwordHistory` stores the last 5 `bcrypt` hashes; `resetPassword` verifies against current and historical hashes before consuming the reset token.
- **Access & Refresh Token Separation**: Short-lived JWT access tokens (`15m`) are kept only in React memory (`AuthContext`), never in `localStorage`. Long-lived refresh tokens are stored as SHA-256 hashes in MongoDB (`refresh_tokens`) and sent to the browser only via `HttpOnly`, `path=/api/auth`, `Secure` + `SameSite=None` (in production) cookies.
- **Refresh Token Rotation & Reuse Detection**: Every refresh revokes the previous token and records `replacedByTokenHash`. Presenting a revoked token revokes the entire `familyId` session chain.
- **Immediate Session Revocation**: `authenticate` verifies both JWT validity and an active, unrevoked session in MongoDB, so logout, password reset, and admin account disablement invalidate access immediately.
- **Single-Use Password Reset Tokens**: Reset tokens are cryptographically random (`40` bytes), stored as SHA-256 hashes with a `15m` TTL index, invalidated on new requests, and consumed atomically (`usedAt`) in `findOneAndUpdate`.

### Authorization & Server-Side Enforcement
- **Role-Based Access Control (RBAC)**: Public `/signup` always assigns `role: "user"`. Admin endpoints (`/api/admin/*`) require `authenticate` + `requireRole('admin')`. Admins cannot disable their own accounts.
- **Server-Side Plan Enforcement**: Active website caps (`1`, `10`, `Unlimited`), shortest schedules (`daily`, `hourly`, `15m`), AI suggestion eligibility, and job queue priorities are enforced on the server (`plan_enforcement.service.js`), never trusted from client UI state.

### SSRF, Crawling & Input Validation
- **URL & DNS SSRF Protection (`url_verifier.service.js`)**: Rejects non-`http(s)` protocols, `localhost`, `.local`/`.internal` suffixes, and literal or DNS-resolved private/loopback/link-local/multicast IPv4 & IPv6 addresses (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`, `fc00::/7`, `fe80::/10`).
- **Crawler Safeguards**: Enforces request timeouts (`CRAWL_TIMEOUT_MS`), identifies itself via `User-Agent`, respects `robots.txt` `Disallow` rules, and limits crawls to homepage + max 5 internal pages.
- **Payload Caps & Error Hygiene**: Request JSON/URL-encoded bodies are capped at `1mb`. Production error responses (`NODE_ENV=production`) omit stack traces.

### Billing & Webhook Authenticity
- **Raw-Body Signature Verification**: `/api/billing/webhook` uses `express.raw` and verifies `stripe-signature` via `stripe.webhooks.constructEvent` (or `crypto.timingSafeEqual` on HMAC-SHA256 for mock mode).
- **Idempotency**: Duplicate webhook events are rejected safely via a unique compound index `{ provider: 1, eventId: 1 }`.

### Transport & Secrets Hygiene
- **CORS Allowlist**: Configured with explicit allowed origin(s) from `CLIENT_URL` and `credentials: true`.
- **Secrets Management**: `.env` is gitignored; `.env.example` contains only placeholder strings.

---

## 2. Known Gaps & Recommended Next Hardening

1. **No Express Rate Limiting Yet**: Auth endpoints (`/api/auth/login`, `/api/auth/signup`, `/api/auth/forgot-password`) and `/api/websites` do not yet have IP/account rate limiting (e.g. `express-rate-limit` + lockout) to mitigate brute-force or email-flooding attacks.
2. **HTTP Redirect & DNS Rebinding Window in Crawler**: `url_verifier.service.js` checks DNS before `fetch`, and `fetch` uses `redirect: 'follow'`. A malicious domain could redirect (`302`) to an internal metadata IP (`169.254.169.254`) or use short-TTL DNS rebinding. **Mitigation:** use `redirect: 'manual'` and validate each redirect hop, and bind a custom HTTP agent that pins the verified public IP.
3. **No Email Verification on Signup**: New signups are active immediately without verifying mailbox ownership.
4. **Cross-Origin Refresh Cookie Trade-Off**: Hosting Frontend on `vercel.app` and Backend on `onrender.com` requires `SameSite=None; Secure`. Adding an explicit double-submit CSRF header on `/api/auth/refresh` (or hosting under a shared parent domain with `SameSite=Lax`) would harden cookie-based refresh requests against CSRF even further.
5. **No Helmet / CSP Headers**: Express does not yet include `helmet` security headers (`X-Content-Type-Options`, `Strict-Transport-Security`, CSP) on backend responses.
