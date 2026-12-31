const test = require('node:test');
const assert = require('node:assert/strict');

const billingRepository = require('../repositories/billing.repository');
const planEnforcementService = require('../services/plan_enforcement.service');
const paymentGateway = require('../services/payment_gateway.service');
const billingService = require('../services/billing.service');

test('planEnforcementService enforces server-side website, schedule, AI, and priority limits', async (t) => {
  t.mock.method(billingRepository, 'countWebsitesByUser', async () => ({
    active: 1,
    pausedByDowngrade: 0,
    total: 1,
  }));

  await assert.rejects(() => planEnforcementService.assertCanAddWebsite('u1', 'free'), {
    statusCode: 403,
  });

  const proCheck = await planEnforcementService.assertCanAddWebsite('u1', 'pro');
  assert.equal(proCheck.allowed, true);

  assert.throws(() => planEnforcementService.assertScheduleAllowed('free', 'hourly'), {
    statusCode: 403,
  });
  assert.throws(() => planEnforcementService.assertScheduleAllowed('pro', '15m'), {
    statusCode: 403,
  });
  assert.equal(planEnforcementService.assertScheduleAllowed('business', '15m'), true);

  assert.throws(() => planEnforcementService.assertCanUseAiSuggestions('free'), {
    statusCode: 403,
  });
  assert.equal(planEnforcementService.assertCanUseAiSuggestions('pro'), true);

  assert.equal(planEnforcementService.getQueuePriority('free'), 1);
  assert.equal(planEnforcementService.getQueuePriority('pro'), 5);
  assert.equal(planEnforcementService.getQueuePriority('business'), 10);
});

test('applyPlanTransition pauses excess websites and clamps schedules on Business to Free downgrade', async (t) => {
  const sites = Array.from({ length: 40 }, (_v, index) => ({
    _id: `site-${index + 1}`,
    schedule: '15m',
  }));

  let pausedIds = [];
  let clampedArgs = null;
  let updatedUserPlan = null;

  t.mock.method(billingRepository, 'updateUserPlanById', async (_uid, planKey) => {
    updatedUserPlan = planKey;
  });
  t.mock.method(billingRepository, 'findActiveWebsitesOrdered', async () => sites);
  t.mock.method(billingRepository, 'pauseExcessWebsites', async (ids) => {
    pausedIds = ids;
    return { modifiedCount: ids.length };
  });
  t.mock.method(billingRepository, 'clampSchedulesForUser', async (_uid, allowed, fallback) => {
    clampedArgs = { allowed, fallback };
    return { modifiedCount: 1 };
  });

  const transition = await planEnforcementService.applyPlanTransition('u1', 'free');

  assert.equal(updatedUserPlan, 'free');
  assert.equal(pausedIds.length, 39);
  assert.equal(pausedIds[0], 'site-2');
  assert.equal(transition.pausedCount, 39);
  assert.equal(clampedArgs.fallback, 'daily');
  assert.equal(transition.clampedSchedulesCount, 1);
});

test('webhook rejects invalid signature, processes valid events, and enforces idempotency', async (t) => {
  const payloadObj = {
    eventId: 'evt_test_1',
    eventType: 'payment_success',
    userId: 'u1',
    plan: 'pro',
  };
  const rawString = JSON.stringify(payloadObj);

  await assert.rejects(
    () =>
      billingService.handleIncomingWebhook({
        rawBody: Buffer.from(rawString, 'utf8'),
        headers: { 'x-mock-signature': 'tampered_signature' },
      }),
    { statusCode: 401 }
  );

  const seenEvents = new Set();
  let updatedPlan = null;
  let transitionPlan = null;

  t.mock.method(billingRepository, 'findSubscriptionByUserId', async () => null);
  t.mock.method(billingRepository, 'recordWebhookEventIdempotent', async ({ provider, eventId }) => {
    const key = `${provider}:${eventId}`;
    if (seenEvents.has(key)) {
      return { duplicate: true, record: null };
    }
    seenEvents.add(key);
    return { duplicate: false, record: { eventId } };
  });
  t.mock.method(billingRepository, 'upsertSubscriptionByUserId', async (_uid, fields) => {
    updatedPlan = fields.plan;
    return fields;
  });
  t.mock.method(planEnforcementService, 'applyPlanTransition', async (_uid, plan) => {
    transitionPlan = plan;
    return { plan, pausedCount: 0, reactivatedCount: 0, clampedSchedulesCount: 0 };
  });

  const validSig = paymentGateway.signMockPayload(rawString);

  const first = await billingService.handleIncomingWebhook({
    rawBody: Buffer.from(rawString, 'utf8'),
    headers: { 'x-mock-signature': validSig },
  });
  assert.equal(first.processed, true);
  assert.equal(first.duplicate, false);
  assert.equal(updatedPlan, 'pro');
  assert.equal(transitionPlan, 'pro');

  const second = await billingService.handleIncomingWebhook({
    rawBody: Buffer.from(rawString, 'utf8'),
    headers: { 'x-mock-signature': validSig },
  });
  assert.equal(second.processed, false);
  assert.equal(second.duplicate, true);
});

test('webhook handles payment_failed and cancelled events properly', async (t) => {
  t.mock.method(billingRepository, 'findSubscriptionByUserId', async () => ({
    userId: 'u1',
    plan: 'business',
    status: 'active',
  }));
  t.mock.method(billingRepository, 'recordWebhookEventIdempotent', async () => ({
    duplicate: false,
    record: {},
  }));

  let lastSubUpdate = null;
  t.mock.method(billingRepository, 'upsertSubscriptionByUserId', async (_uid, fields) => {
    lastSubUpdate = fields;
    return fields;
  });
  t.mock.method(planEnforcementService, 'applyPlanTransition', async (_uid, plan) => ({
    plan,
    pausedCount: 5,
    reactivatedCount: 0,
    clampedSchedulesCount: 1,
  }));

  const failedBody = JSON.stringify({
    eventId: 'evt_fail_1',
    eventType: 'payment_failed',
    userId: 'u1',
  });
  const failedRes = await billingService.handleIncomingWebhook({
    rawBody: Buffer.from(failedBody, 'utf8'),
    headers: { 'x-mock-signature': paymentGateway.signMockPayload(failedBody) },
  });
  assert.equal(failedRes.processed, true);
  assert.equal(lastSubUpdate.status, 'past_due');

  const cancelBody = JSON.stringify({
    eventId: 'evt_cancel_1',
    eventType: 'cancelled',
    userId: 'u1',
    plan: 'free',
  });
  const cancelRes = await billingService.handleIncomingWebhook({
    rawBody: Buffer.from(cancelBody, 'utf8'),
    headers: { 'x-mock-signature': paymentGateway.signMockPayload(cancelBody) },
  });
  assert.equal(cancelRes.processed, true);
  assert.equal(lastSubUpdate.plan, 'free');
  assert.equal(lastSubUpdate.status, 'cancelled');
  assert.equal(cancelRes.transition.pausedCount, 5);
});
