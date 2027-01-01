const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const dns = require('dns').promises;
const bcrypt = require('bcrypt');
const mongoose = require('mongoose');

const app = require('../index');
const userRepository = require('../repositories/user.repository');
const authTokenRepository = require('../repositories/auth_token.repository');
const billingRepository = require('../repositories/billing.repository');
const websiteRepository = require('../repositories/website.repository');
const emailService = require('../services/email.service');
const paymentGateway = require('../services/payment_gateway.service');
const auditJobService = require('../services/audit_job.service');

function extractCookieValue(setCookieHeader, cookieName) {
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader].filter(Boolean);
  for (const item of list) {
    const firstPart = item.split(';')[0];
    if (firstPart.startsWith(`${cookieName}=`)) {
      return firstPart;
    }
  }
  return '';
}

function createInMemoryStores(t) {
  const users = [];
  const refreshTokens = [];
  const resetTokens = [];
  const subscriptions = [];
  const webhookEvents = [];
  const websites = [];
  const auditRuns = [];

  const toOid = () => new mongoose.Types.ObjectId();

  t.mock.method(userRepository, 'findByEmail', async (email, opts = {}) => {
    const found = users.find((u) => u.email === email.toLowerCase().trim()) || null;
    if (!found) return null;
    const clone = { ...found };
    if (!opts.includePassword) delete clone.passwordHash;
    if (!opts.includePasswordHistory) delete clone.passwordHistory;
    return clone;
  });

  t.mock.method(userRepository, 'findById', async (id, opts = {}) => {
    const found = users.find((u) => String(u._id) === String(id)) || null;
    if (!found) return null;
    const clone = { ...found };
    if (!opts.includePassword) delete clone.passwordHash;
    if (!opts.includePasswordHistory) delete clone.passwordHistory;
    return clone;
  });

  t.mock.method(userRepository, 'createUser', async ({ name, email, passwordHash, role = 'user' }) => {
    const normalized = email.toLowerCase().trim();
    if (users.some((u) => u.email === normalized)) {
      throw Object.assign(new Error('Duplicate'), { code: 11000, keyValue: { email: normalized } });
    }
    const doc = {
      _id: toOid(),
      name,
      email: normalized,
      passwordHash,
      passwordHistory: [passwordHash],
      role,
      isDisabled: false,
      currentPlan: 'free',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    users.push(doc);
    return { ...doc };
  });

  t.mock.method(userRepository, 'updatePasswordById', async (userId, passwordHash) => {
    const user = users.find((u) => String(u._id) === String(userId));
    if (!user) return null;
    user.passwordHash = passwordHash;
    user.passwordHistory = [...(user.passwordHistory || []), passwordHash].slice(-5);
    user.updatedAt = new Date();
    return { ...user };
  });

  t.mock.method(userRepository, 'updateStatusById', async (userId, isDisabled) => {
    const user = users.find((u) => String(u._id) === String(userId));
    if (!user) return null;
    user.isDisabled = isDisabled;
    user.updatedAt = new Date();
    return { ...user };
  });

  t.mock.method(userRepository, 'listUsers', async ({ search = '', role, isDisabled, page = 1, limit = 20 } = {}) => {
    const filtered = users.filter((u) => {
      if (search && !u.name.toLowerCase().includes(search.toLowerCase()) && !u.email.toLowerCase().includes(search.toLowerCase())) {
        return false;
      }
      if (role && u.role !== role) return false;
      if (typeof isDisabled === 'boolean' && u.isDisabled !== isDisabled) return false;
      return true;
    });
    const start = (page - 1) * limit;
    return {
      users: filtered.slice(start, start + limit).map((u) => ({ ...u })),
      total: filtered.length,
      page,
      limit,
    };
  });

  t.mock.method(authTokenRepository, 'createRefreshToken', async ({ userId, tokenHash, familyId, expiresAt }) => {
    const doc = {
      _id: toOid(),
      userId: String(userId),
      tokenHash,
      familyId,
      expiresAt,
      revokedAt: null,
      replacedByTokenHash: null,
      createdAt: new Date(),
    };
    refreshTokens.push(doc);
    return { ...doc };
  });

  t.mock.method(authTokenRepository, 'findRefreshTokenByHash', async (tokenHash) => {
    const found = refreshTokens.find((rt) => rt.tokenHash === tokenHash);
    return found ? { ...found } : null;
  });

  t.mock.method(authTokenRepository, 'rotateRefreshToken', async (tokenId, replacedByTokenHash) => {
    const found = refreshTokens.find((rt) => String(rt._id) === String(tokenId) && rt.revokedAt === null);
    if (!found) return null;
    found.revokedAt = new Date();
    found.replacedByTokenHash = replacedByTokenHash;
    return { ...found };
  });

  t.mock.method(authTokenRepository, 'revokeRefreshTokenFamily', async (familyId) => {
    for (const rt of refreshTokens) {
      if (rt.familyId === familyId && rt.revokedAt === null) {
        rt.revokedAt = new Date();
      }
    }
  });

  t.mock.method(authTokenRepository, 'revokeAllUserRefreshTokens', async (userId) => {
    for (const rt of refreshTokens) {
      if (String(rt.userId) === String(userId) && rt.revokedAt === null) {
        rt.revokedAt = new Date();
      }
    }
  });

  t.mock.method(authTokenRepository, 'hasActiveSession', async (userId, familyId) => {
    const now = new Date();
    return refreshTokens.some(
      (rt) =>
        String(rt.userId) === String(userId) &&
        rt.familyId === familyId &&
        rt.revokedAt === null &&
        rt.expiresAt > now
    );
  });

  t.mock.method(authTokenRepository, 'invalidatePendingResetTokens', async (userId) => {
    for (const prt of resetTokens) {
      if (String(prt.userId) === String(userId) && prt.usedAt === null) {
        prt.usedAt = new Date();
      }
    }
  });

  t.mock.method(authTokenRepository, 'createPasswordResetToken', async ({ userId, tokenHash, expiresAt }) => {
    const doc = { _id: toOid(), userId: String(userId), tokenHash, expiresAt, usedAt: null };
    resetTokens.push(doc);
    return { ...doc };
  });

  t.mock.method(authTokenRepository, 'findActiveResetToken', async (tokenHash) => {
    const now = new Date();
    const found = resetTokens.find(
      (prt) => prt.tokenHash === tokenHash && prt.usedAt === null && prt.expiresAt > now
    );
    return found ? { ...found } : null;
  });

  t.mock.method(authTokenRepository, 'consumePasswordResetToken', async (tokenHash) => {
    const now = new Date();
    const found = resetTokens.find(
      (prt) => prt.tokenHash === tokenHash && prt.usedAt === null && prt.expiresAt > now
    );
    if (!found) return null;
    found.usedAt = new Date();
    return { ...found };
  });

  t.mock.method(billingRepository, 'findSubscriptionByUserId', async (userId) => {
    const found = subscriptions.find((s) => String(s.userId) === String(userId));
    return found ? { ...found } : null;
  });

  t.mock.method(billingRepository, 'upsertSubscriptionByUserId', async (userId, fields) => {
    let existing = subscriptions.find((s) => String(s.userId) === String(userId));
    if (!existing) {
      existing = {
        _id: toOid(),
        userId: String(userId),
        plan: 'free',
        status: 'active',
        provider: 'mock',
        providerCustomerId: null,
        providerSubscriptionId: null,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
        updatedAt: new Date(),
      };
      subscriptions.push(existing);
    }
    Object.assign(existing, fields, { updatedAt: new Date() });
    return { ...existing };
  });

  t.mock.method(billingRepository, 'updateUserPlanById', async (userId, planKey) => {
    const user = users.find((u) => String(u._id) === String(userId));
    if (!user) return null;
    user.currentPlan = planKey;
    return { ...user };
  });

  t.mock.method(billingRepository, 'recordWebhookEventIdempotent', async ({ provider, eventId, eventType, userId, payload }) => {
    if (webhookEvents.some((e) => e.provider === provider && e.eventId === eventId)) {
      return { duplicate: true, record: null };
    }
    const record = {
      _id: toOid(),
      provider,
      eventId,
      eventType,
      userId: userId ? String(userId) : null,
      payload,
      processedAt: new Date(),
    };
    webhookEvents.push(record);
    return { duplicate: false, record };
  });

  t.mock.method(billingRepository, 'listUserWebhookEvents', async (userId, limit = 10) => {
    return webhookEvents
      .filter((e) => String(e.userId) === String(userId))
      .slice(-limit)
      .reverse();
  });

  t.mock.method(billingRepository, 'countWebsitesByUser', async (userId) => {
    const owned = websites.filter((w) => String(w.userId) === String(userId));
    return {
      active: owned.filter((w) => w.isActive).length,
      pausedByDowngrade: owned.filter((w) => !w.isActive && w.pausedReason === 'plan_downgrade').length,
      total: owned.length,
    };
  });

  t.mock.method(billingRepository, 'findActiveWebsitesOrdered', async (userId) => {
    return websites.filter((w) => String(w.userId) === String(userId) && w.isActive);
  });

  t.mock.method(billingRepository, 'findDowngradePausedWebsitesOrdered', async (userId) => {
    return websites.filter(
      (w) => String(w.userId) === String(userId) && !w.isActive && w.pausedReason === 'plan_downgrade'
    );
  });

  t.mock.method(billingRepository, 'pauseExcessWebsites', async (ids) => {
    let count = 0;
    const set = new Set(ids.map(String));
    for (const w of websites) {
      if (set.has(String(w._id))) {
        w.isActive = false;
        w.pausedReason = 'plan_downgrade';
        count += 1;
      }
    }
    return { modifiedCount: count };
  });

  t.mock.method(billingRepository, 'reactivateWebsites', async (ids) => {
    let count = 0;
    const set = new Set(ids.map(String));
    for (const w of websites) {
      if (set.has(String(w._id))) {
        w.isActive = true;
        w.pausedReason = null;
        count += 1;
      }
    }
    return { modifiedCount: count };
  });

  t.mock.method(billingRepository, 'clampSchedulesForUser', async (userId, allowed, fallback) => {
    let count = 0;
    for (const w of websites) {
      if (String(w.userId) === String(userId) && w.isActive && !allowed.includes(w.schedule)) {
        w.schedule = fallback;
        count += 1;
      }
    }
    return { modifiedCount: count };
  });

  t.mock.method(websiteRepository, 'findWebsitesByUserId', async (userId) => {
    return websites.filter((w) => String(w.userId) === String(userId)).map((w) => ({ ...w }));
  });

  t.mock.method(websiteRepository, 'findWebsiteByIdAndUserId', async (websiteId, userId) => {
    const found = websites.find(
      (w) => String(w._id) === String(websiteId) && String(w.userId) === String(userId)
    );
    return found ? { ...found } : null;
  });

  t.mock.method(websiteRepository, 'findWebsiteById', async (websiteId) => {
    const found = websites.find((w) => String(w._id) === String(websiteId));
    return found ? { ...found } : null;
  });

  t.mock.method(websiteRepository, 'createWebsite', async (payload) => {
    if (websites.some((w) => String(w.userId) === String(payload.userId) && w.url === payload.url)) {
      throw Object.assign(new Error('Duplicate'), { code: 11000 });
    }
    const doc = {
      _id: toOid(),
      ...payload,
      userId: String(payload.userId),
      lastRunAt: null,
      lastScore: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    websites.push(doc);
    return { ...doc };
  });

  t.mock.method(websiteRepository, 'updateWebsiteById', async (websiteId, updateFields) => {
    const found = websites.find((w) => String(w._id) === String(websiteId));
    if (!found) return null;
    Object.assign(found, updateFields, { updatedAt: new Date() });
    return { ...found };
  });

  t.mock.method(websiteRepository, 'deleteWebsiteById', async (websiteId) => {
    const idx = websites.findIndex((w) => String(w._id) === String(websiteId));
    if (idx === -1) return null;
    return websites.splice(idx, 1)[0];
  });

  t.mock.method(websiteRepository, 'deleteAuditRunsByWebsite', async (websiteId) => {
    for (let i = auditRuns.length - 1; i >= 0; i -= 1) {
      if (String(auditRuns[i].websiteId) === String(websiteId)) {
        auditRuns.splice(i, 1);
      }
    }
  });

  t.mock.method(websiteRepository, 'createAuditRunIdempotent', async (payload) => {
    const existing = auditRuns.find((r) => r.idempotencyKey === payload.idempotencyKey);
    if (existing) return { duplicate: true, run: { ...existing } };
    const doc = {
      _id: toOid(),
      ...payload,
      websiteId: String(payload.websiteId),
      userId: String(payload.userId),
      status: 'queued',
      attemptCount: 0,
      nextRetryAt: null,
      lockUntil: null,
      failureReason: null,
      report: null,
      aiSuggestions: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    auditRuns.push(doc);
    return { duplicate: false, run: { ...doc } };
  });

  t.mock.method(websiteRepository, 'claimNextEligibleAuditRun', async (now = new Date(), lockDurationMs = 120000) => {
    const eligible = auditRuns
      .filter(
        (r) =>
          (r.status === 'queued' && (!r.nextRetryAt || r.nextRetryAt <= now)) ||
          (r.status === 'running' && r.lockUntil && r.lockUntil <= now)
      )
      .sort((a, b) => b.priority - a.priority || a.createdAt - b.createdAt);

    if (eligible.length === 0) return null;
    const job = eligible[0];
    job.status = 'running';
    job.lockUntil = new Date(now.getTime() + lockDurationMs);
    job.startedAt = now;
    return { ...job };
  });

  t.mock.method(websiteRepository, 'markAuditRunCompleted', async (runId, { report, aiSuggestions }) => {
    const run = auditRuns.find((r) => String(r._id) === String(runId));
    if (!run) return null;
    run.status = 'completed';
    run.lockUntil = null;
    run.completedAt = new Date();
    run.failureReason = null;
    run.report = report;
    run.aiSuggestions = aiSuggestions;
    return { ...run };
  });

  t.mock.method(websiteRepository, 'updateAuditRunAiSuggestions', async (runId, aiSuggestions) => {
    const run = auditRuns.find((r) => String(r._id) === String(runId));
    if (!run) return null;
    run.aiSuggestions = aiSuggestions;
    return { ...run };
  });

  t.mock.method(websiteRepository, 'listAuditRunsByWebsite', async (websiteId, userId, { page = 1, limit = 20 } = {}) => {
    const filtered = auditRuns
      .filter((r) => String(r.websiteId) === String(websiteId) && String(r.userId) === String(userId))
      .sort((a, b) => b.createdAt - a.createdAt);
    const start = (page - 1) * limit;
    return {
      runs: filtered.slice(start, start + limit).map((r) => ({ ...r })),
      total: filtered.length,
      page,
      limit,
    };
  });

  t.mock.method(websiteRepository, 'findAuditRunById', async (runId, websiteId, userId) => {
    const found = auditRuns.find(
      (r) =>
        String(r._id) === String(runId) &&
        String(r.websiteId) === String(websiteId) &&
        String(r.userId) === String(userId)
    );
    return found ? { ...found } : null;
  });

  return { users, refreshTokens, resetTokens, subscriptions, webhookEvents, websites, auditRuns };
}

test('End-to-end HTTP suite across Auth, Admin RBAC, Billing, Websites, Background Audits, AI Suggestions & Edge Cases', async (t) => {
  const stores = createInMemoryStores(t);
  let lastResetToken = '';

  t.mock.method(paymentGateway, 'getActiveProvider', () => 'mock');

  t.mock.method(emailService, 'sendPasswordResetEmail', async (payload) => {
    lastResetToken = payload.token;
    return { delivered: true };
  });

  t.mock.method(dns, 'lookup', async (hostname) => {
    if (hostname === 'nonexistent.invalid') {
      throw new Error('ENOTFOUND');
    }
    return [{ address: '93.184.216.34', family: 4 }];
  });

  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const urlStr = String(input);
    if (urlStr.startsWith('http://127.0.0.1:')) {
      return realFetch(input, init);
    }
    if (urlStr === 'https://example.com/robots.txt') {
      return {
        ok: true,
        status: 200,
        url: urlStr,
        async text() {
          return 'User-agent: *\nDisallow: /private\n';
        },
      };
    }
    if (urlStr === 'https://example.com/sitemap.xml') {
      return {
        ok: true,
        status: 200,
        url: urlStr,
        async text() {
          return '<urlset><url><loc>https://example.com</loc></url></urlset>';
        },
      };
    }
    if (urlStr.startsWith('https://example.com')) {
      return {
        ok: true,
        status: 200,
        url: urlStr,
        async text() {
          return '<html><head><title>Example Live Domain</title><meta name="description" content="Live site" /><script type="application/ld+json">{}</script></head><body><h1>Welcome</h1><img src="/logo.png" alt="Logo" /><a href="/about">About</a></body></html>';
        },
      };
    }
    if (urlStr.includes('openrouter.ai') || urlStr.includes('groq.com') || urlStr.includes('generativelanguage')) {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    summary: 'E2E AI recommendations ready.',
                    recommendations: {
                      seo: ['Add canonical URL'],
                      speed: ['Cache static assets'],
                      accessibility: ['Verify focus indicators'],
                      content: ['Expand About page copy'],
                    },
                  }),
                },
              },
            ],
          };
        },
      };
    }
    return {
      ok: false,
      status: 404,
      url: urlStr,
      async text() {
        return '';
      },
    };
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const healthRes = await realFetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);

    const specRes = await realFetch(`${baseUrl}/api-docs.json`);
    const spec = await specRes.json();
    assert.ok(spec.paths['/api/auth/signup']);
    assert.ok(spec.paths['/api/billing/webhook']);
    assert.ok(spec.paths['/api/websites']);

    const unknownRes = await realFetch(`${baseUrl}/api/unknown-route`);
    assert.equal(unknownRes.status, 404);

    const badJsonRes = await realFetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(badJsonRes.status, 400);

    const weakSignupRes = await realFetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'User', email: 'u1@example.com', password: 'weak' }),
    });
    assert.equal(weakSignupRes.status, 400);

    const signupRes = await realFetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test User', email: 'u1@example.com', password: 'Bhakti@1234' }),
    });
    assert.equal(signupRes.status, 201);
    const signupJson = await signupRes.json();
    const userToken = signupJson.data.accessToken;
    const userId = signupJson.data.user.id;
    let userRefreshCookie = extractCookieValue(signupRes.headers.get('set-cookie'), 'flowpilot_refresh');
    assert.ok(userRefreshCookie);

    const meInitial = await realFetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(meInitial.status, 200);

    const dupSignupRes = await realFetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Dup', email: 'u1@example.com', password: 'Bhakti@1234' }),
    });
    assert.equal(dupSignupRes.status, 409);

    const refreshRes = await realFetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: userRefreshCookie },
    });
    assert.equal(refreshRes.status, 200);
    const refreshJson = await refreshRes.json();
    const rotatedCookie = extractCookieValue(refreshRes.headers.get('set-cookie'), 'flowpilot_refresh');
    assert.notEqual(rotatedCookie, userRefreshCookie);

    const reuseRes = await realFetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: userRefreshCookie },
    });
    assert.equal(reuseRes.status, 401);

    const meAfterReuse = await realFetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${refreshJson.data.accessToken}` },
    });
    assert.equal(meAfterReuse.status, 401);

    const forgotRes = await realFetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'u1@example.com' }),
    });
    assert.equal(forgotRes.status, 200);
    assert.ok(lastResetToken);

    const reusePwdRes = await realFetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: lastResetToken, newPassword: 'Bhakti@1234' }),
    });
    assert.equal(reusePwdRes.status, 400);

    const resetOkRes = await realFetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: lastResetToken, newPassword: 'Bhakti@5678' }),
    });
    assert.equal(resetOkRes.status, 200);

    const resetTwiceRes = await realFetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: lastResetToken, newPassword: 'Bhakti@9999' }),
    });
    assert.equal(resetTwiceRes.status, 400);

    const loginNewRes = await realFetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'u1@example.com', password: 'Bhakti@5678' }),
    });
    assert.equal(loginNewRes.status, 200);
    const loginNewJson = await loginNewRes.json();
    const activeUserToken = loginNewJson.data.accessToken;
    userRefreshCookie = extractCookieValue(loginNewRes.headers.get('set-cookie'), 'flowpilot_refresh');

    const forbiddenAdminRes = await realFetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${activeUserToken}` },
    });
    assert.equal(forbiddenAdminRes.status, 403);

    const adminHash = await bcrypt.hash('Admin@12345', 4);
    await userRepository.createUser({
      name: 'Admin',
      email: 'admin@example.com',
      passwordHash: adminHash,
      role: 'admin',
    });

    const adminLoginRes = await realFetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@example.com', password: 'Admin@12345' }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminJson = await adminLoginRes.json();
    const adminToken = adminJson.data.accessToken;
    const adminId = adminJson.data.user.id;

    const adminListRes = await realFetch(`${baseUrl}/api/admin/users?role=user`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminListRes.status, 200);
    const adminListJson = await adminListRes.json();
    assert.equal(adminListJson.data.length, 1);

    const selfDisableRes = await realFetch(`${baseUrl}/api/admin/users/${adminId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ isDisabled: true }),
    });
    assert.equal(selfDisableRes.status, 400);

    const disableUserRes = await realFetch(`${baseUrl}/api/admin/users/${userId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ isDisabled: true }),
    });
    assert.equal(disableUserRes.status, 200);

    const disabledMeRes = await realFetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${activeUserToken}` },
    });
    assert.equal(disabledMeRes.status, 403);

    await realFetch(`${baseUrl}/api/admin/users/${userId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ isDisabled: false }),
    });

    const reloginRes = await realFetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'u1@example.com', password: 'Bhakti@5678' }),
    });
    const reloginJson = await reloginRes.json();
    const userAuthH = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${reloginJson.data.accessToken}`,
    };

    const badSiteRes = await realFetch(`${baseUrl}/api/websites`, {
      method: 'POST',
      headers: userAuthH,
      body: JSON.stringify({ url: 'http://127.0.0.1:5000', schedule: 'daily' }),
    });
    assert.equal(badSiteRes.status, 400);

    const freeHourlyRes = await realFetch(`${baseUrl}/api/websites`, {
      method: 'POST',
      headers: userAuthH,
      body: JSON.stringify({ url: 'https://example.com', schedule: 'hourly' }),
    });
    assert.equal(freeHourlyRes.status, 403);

    const createSite1 = await realFetch(`${baseUrl}/api/websites`, {
      method: 'POST',
      headers: userAuthH,
      body: JSON.stringify({ url: 'https://example.com', name: 'Main Site', schedule: 'daily' }),
    });
    assert.equal(createSite1.status, 201);
    const site1Json = await createSite1.json();
    const site1Id = site1Json.data.website.id;
    const run1Id = site1Json.data.initialRunId;

    const freeCapRes = await realFetch(`${baseUrl}/api/websites`, {
      method: 'POST',
      headers: userAuthH,
      body: JSON.stringify({ url: 'https://example.com/2', schedule: 'daily' }),
    });
    assert.equal(freeCapRes.status, 403);

    await auditJobService.processNextAuditJob();

    const freeAiRegenRes = await realFetch(
      `${baseUrl}/api/websites/${site1Id}/runs/${run1Id}/ai-suggestions`,
      {
        method: 'POST',
        headers: userAuthH,
      }
    );
    assert.equal(freeAiRegenRes.status, 403);

    const checkoutRes = await realFetch(`${baseUrl}/api/billing/checkout`, {
      method: 'POST',
      headers: userAuthH,
      body: JSON.stringify({ plan: 'pro' }),
    });
    assert.equal(checkoutRes.status, 201);
    const checkoutJson = await checkoutRes.json();

    const simRes = await realFetch(`${baseUrl}/api/billing/mock/simulate`, {
      method: 'POST',
      headers: userAuthH,
      body: JSON.stringify({
        sessionId: checkoutJson.data.sessionId,
        plan: 'pro',
        eventType: 'payment_success',
      }),
    });
    assert.equal(simRes.status, 200);

    const proAiRegenRes = await realFetch(
      `${baseUrl}/api/websites/${site1Id}/runs/${run1Id}/ai-suggestions`,
      {
        method: 'POST',
        headers: userAuthH,
      }
    );
    assert.equal(proAiRegenRes.status, 200);
    const proAiJson = await proAiRegenRes.json();
    assert.equal(proAiJson.data.run.aiSuggestions.status, 'completed');
    assert.ok(proAiJson.data.run.aiSuggestions.recommendations.seo.length > 0);

    const createSite2 = await realFetch(`${baseUrl}/api/websites`, {
      method: 'POST',
      headers: userAuthH,
      body: JSON.stringify({ url: 'https://example.com/pricing', schedule: 'hourly' }),
    });
    assert.equal(createSite2.status, 201);

    const downgradeRes = await realFetch(`${baseUrl}/api/billing/change-plan`, {
      method: 'POST',
      headers: userAuthH,
      body: JSON.stringify({ plan: 'free' }),
    });
    assert.equal(downgradeRes.status, 200);
    const downgradeJson = await downgradeRes.json();
    assert.equal(downgradeJson.data.transition.pausedCount, 1);

    const badWebhookRes = await realFetch(`${baseUrl}/api/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-mock-signature': 'bad' },
      body: JSON.stringify({ eventId: 'e_bad', eventType: 'payment_success', userId }),
    });
    assert.equal(badWebhookRes.status, 401);

    const delSiteRes = await realFetch(`${baseUrl}/api/websites/${site1Id}`, {
      method: 'DELETE',
      headers: userAuthH,
    });
    assert.equal(delSiteRes.status, 200);

    const afterDelRes = await realFetch(`${baseUrl}/api/websites/${site1Id}`, {
      headers: userAuthH,
    });
    assert.equal(afterDelRes.status, 404);

    assert.ok(stores.users.length >= 2);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
