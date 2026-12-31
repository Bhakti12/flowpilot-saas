const crypto = require('crypto');
const envConfig = require('../configs/env_config');
const { AppError } = require('../configs/error_handler');
const { getPlanConfig, listPlans } = require('../configs/plans');
const billingRepository = require('../repositories/billing.repository');
const planEnforcementService = require('./plan_enforcement.service');
const paymentGateway = require('./payment_gateway.service');

async function getPlansCatalog() {
  try {
    return {
      provider: paymentGateway.getActiveProvider(),
      plans: listPlans(),
    };
  } catch (error) {
    console.error('billingService.getPlansCatalog failed:', error.message);
    throw error;
  }
}

async function getBillingSummary(userId, currentUser) {
  try {
    let subscription = await billingRepository.findSubscriptionByUserId(userId);
    if (!subscription) {
      subscription = await billingRepository.upsertSubscriptionByUserId(userId, {
        plan: currentUser?.currentPlan || 'free',
        status: 'active',
        provider: paymentGateway.getActiveProvider(),
      });
    }

    const effectivePlanKey =
      subscription.status === 'cancelled' ? 'free' : subscription.plan || 'free';
    const planConfig = getPlanConfig(effectivePlanKey) || getPlanConfig('free');
    const [usage, recentEvents] = await Promise.all([
      billingRepository.countWebsitesByUser(userId),
      billingRepository.listUserWebhookEvents(userId, 10),
    ]);

    return {
      provider: paymentGateway.getActiveProvider(),
      subscription: {
        id: String(subscription._id),
        plan: subscription.plan,
        status: subscription.status,
        provider: subscription.provider,
        currentPeriodEnd: subscription.currentPeriodEnd,
        cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
        updatedAt: subscription.updatedAt,
      },
      planLimits: planConfig,
      usage,
      recentEvents,
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('billingService.getBillingSummary failed:', error.message);
    }
    throw error;
  }
}

async function startCheckout({ user, planKey }) {
  try {
    const plan = getPlanConfig(planKey);
    if (!plan) {
      throw new AppError('Invalid subscription plan requested', 400);
    }

    if (plan.key === 'free') {
      return await changePlan({ user, targetPlanKey: 'free' });
    }

    const clientBase = String(envConfig.clientUrl || 'http://localhost:5173').replace(/\/$/, '');
    const successUrl = `${clientBase}/billing?checkout=success&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${clientBase}/billing?checkout=cancelled`;

    const session = await paymentGateway.createCheckoutSession({
      user,
      planKey: plan.key,
      successUrl,
      cancelUrl,
    });

    return {
      mode: session.provider,
      sessionId: session.sessionId,
      checkoutUrl: session.checkoutUrl,
      plan: session.plan,
      amountUsd: session.amountUsd,
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('billingService.startCheckout failed:', error.message);
    }
    throw error;
  }
}

async function applyNormalizedWebhookEvent(normalized) {
  try {
    if (normalized.eventType === 'ignored') {
      return { processed: false, duplicate: false, ignored: true };
    }

    let resolvedUserId = normalized.userId;
    let existingSubscription = null;

    if (!resolvedUserId && normalized.providerSubscriptionId) {
      existingSubscription = await billingRepository.findSubscriptionByProviderSubId(
        normalized.providerSubscriptionId
      );
      if (existingSubscription) {
        resolvedUserId = String(existingSubscription.userId);
      }
    } else if (resolvedUserId) {
      existingSubscription = await billingRepository.findSubscriptionByUserId(resolvedUserId);
    }

    if (!resolvedUserId) {
      throw new AppError('Unable to resolve user for webhook event', 400);
    }

    const idempotency = await billingRepository.recordWebhookEventIdempotent({
      provider: normalized.provider,
      eventId: normalized.eventId,
      eventType: normalized.eventType,
      userId: resolvedUserId,
      payload: normalized.rawPayload,
    });

    if (idempotency.duplicate) {
      return {
        processed: false,
        duplicate: true,
        eventId: normalized.eventId,
        eventType: normalized.eventType,
      };
    }

    let targetPlan = normalized.plan || existingSubscription?.plan || 'free';
    let targetStatus = existingSubscription?.status || 'active';
    let transition = null;

    if (normalized.eventType === 'payment_success' || normalized.eventType === 'plan_changed') {
      targetStatus = 'active';
      const subscription = await billingRepository.upsertSubscriptionByUserId(resolvedUserId, {
        plan: targetPlan,
        status: targetStatus,
        provider: normalized.provider,
        providerCustomerId:
          normalized.providerCustomerId || existingSubscription?.providerCustomerId || null,
        providerSubscriptionId:
          normalized.providerSubscriptionId || existingSubscription?.providerSubscriptionId || null,
        currentPeriodEnd:
          normalized.currentPeriodEnd || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        cancelAtPeriodEnd: Boolean(normalized.cancelAtPeriodEnd),
      });
      transition = await planEnforcementService.applyPlanTransition(resolvedUserId, targetPlan);

      return {
        processed: true,
        duplicate: false,
        eventType: normalized.eventType,
        subscription,
        transition,
      };
    }

    if (normalized.eventType === 'cancelled') {
      targetPlan = 'free';
      targetStatus = 'cancelled';
      const subscription = await billingRepository.upsertSubscriptionByUserId(resolvedUserId, {
        plan: 'free',
        status: 'cancelled',
        provider: normalized.provider,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
      });
      transition = await planEnforcementService.applyPlanTransition(resolvedUserId, 'free');

      return {
        processed: true,
        duplicate: false,
        eventType: normalized.eventType,
        subscription,
        transition,
      };
    }

    if (normalized.eventType === 'payment_failed') {
      targetStatus = 'past_due';
      const subscription = await billingRepository.upsertSubscriptionByUserId(resolvedUserId, {
        plan: existingSubscription?.plan || 'free',
        status: 'past_due',
        provider: normalized.provider,
      });

      return {
        processed: true,
        duplicate: false,
        eventType: normalized.eventType,
        subscription,
        transition: null,
      };
    }

    return {
      processed: false,
      duplicate: false,
      eventType: normalized.eventType,
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('billingService.applyNormalizedWebhookEvent failed:', error.message);
    }
    throw error;
  }
}

async function handleIncomingWebhook({ rawBody, headers }) {
  try {
    const normalized = paymentGateway.normalizeWebhookEvent({ rawBody, headers });
    return await applyNormalizedWebhookEvent(normalized);
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('billingService.handleIncomingWebhook failed:', error.message);
    }
    throw error;
  }
}

async function simulateMockCheckoutEvent({ user, sessionId, planKey, eventType }) {
  try {
    if (paymentGateway.getActiveProvider() !== 'mock') {
      throw new AppError('Mock checkout simulation is only available in mock billing mode', 400);
    }

    const validEvents = ['payment_success', 'plan_changed', 'cancelled', 'payment_failed'];
    if (!validEvents.includes(eventType)) {
      throw new AppError('Unsupported billing event type', 400);
    }

    const payload = {
      eventId: `mock_evt_${crypto.randomUUID()}`,
      eventType,
      userId: String(user.id),
      plan: eventType === 'cancelled' ? 'free' : planKey,
      providerCustomerId: `mock_cus_${user.id}`,
      providerSubscriptionId: sessionId || `mock_sub_${user.id}`,
      currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      cancelAtPeriodEnd: false,
    };

    const rawBodyString = JSON.stringify(payload);
    const signature = paymentGateway.signMockPayload(rawBodyString);

    return await handleIncomingWebhook({
      rawBody: Buffer.from(rawBodyString, 'utf8'),
      headers: {
        'x-mock-signature': signature,
      },
    });
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('billingService.simulateMockCheckoutEvent failed:', error.message);
    }
    throw error;
  }
}

async function verifyStripeCheckoutSession({ user, sessionId }) {
  try {
    if (paymentGateway.getActiveProvider() !== 'stripe') {
      throw new AppError('Stripe checkout verification is only available in stripe mode', 400);
    }

    const session = await paymentGateway.retrieveStripeCheckoutSession(sessionId);
    const sessionUserId = session.metadata?.userId || session.client_reference_id;
    if (String(sessionUserId) !== String(user.id)) {
      throw new AppError('Checkout session does not belong to the authenticated user', 403);
    }

    if (session.payment_status !== 'paid' && session.status !== 'complete') {
      throw new AppError('Payment has not completed yet', 400);
    }

    const planKey = session.metadata?.plan || 'pro';
    const subId =
      typeof session.subscription === 'string'
        ? session.subscription
        : session.subscription?.id || null;

    return await applyNormalizedWebhookEvent({
      provider: 'stripe',
      eventId: `verify_${session.id}`,
      eventType: 'payment_success',
      userId: String(user.id),
      plan: planKey,
      providerCustomerId:
        typeof session.customer === 'string' ? session.customer : session.customer?.id || null,
      providerSubscriptionId: subId,
      currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      cancelAtPeriodEnd: false,
      rawPayload: { verifiedFromSession: session.id },
    });
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('billingService.verifyStripeCheckoutSession failed:', error.message);
    }
    throw error;
  }
}

async function changePlan({ user, targetPlanKey }) {
  try {
    const targetPlan = getPlanConfig(targetPlanKey);
    if (!targetPlan) {
      throw new AppError('Invalid plan selected', 400);
    }

    const existing = await billingRepository.findSubscriptionByUserId(user.id);
    const currentPlanKey = existing?.plan || user.currentPlan || 'free';

    if (currentPlanKey === targetPlan.key && existing?.status === 'active') {
      throw new AppError(`You are already on the ${targetPlan.name} plan`, 400);
    }

    const currentRank = { free: 0, pro: 1, business: 2 }[currentPlanKey] ?? 0;
    const targetRank = { free: 0, pro: 1, business: 2 }[targetPlan.key] ?? 0;

    if (targetRank > currentRank && targetPlan.key !== 'free') {
      return await startCheckout({ user, planKey: targetPlan.key });
    }

    if (
      existing?.provider === 'stripe' &&
      existing?.providerSubscriptionId &&
      targetPlan.key === 'free'
    ) {
      await paymentGateway.cancelStripeSubscription(existing.providerSubscriptionId, true);
    }

    const subscription = await billingRepository.upsertSubscriptionByUserId(user.id, {
      plan: targetPlan.key,
      status: 'active',
      provider: existing?.provider || paymentGateway.getActiveProvider(),
      currentPeriodEnd:
        targetPlan.key === 'free' ? null : existing?.currentPeriodEnd || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      cancelAtPeriodEnd: false,
    });

    await billingRepository.recordWebhookEventIdempotent({
      provider: existing?.provider || paymentGateway.getActiveProvider(),
      eventId: `plan_change_${crypto.randomUUID()}`,
      eventType: 'plan_changed',
      userId: user.id,
      payload: { fromPlan: currentPlanKey, toPlan: targetPlan.key },
    });

    const transition = await planEnforcementService.applyPlanTransition(user.id, targetPlan.key);

    return {
      mode: 'direct',
      subscription,
      transition,
      message: `Switched to ${targetPlan.name} plan successfully.`,
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('billingService.changePlan failed:', error.message);
    }
    throw error;
  }
}

async function cancelSubscription({ user, immediate = false }) {
  try {
    const existing = await billingRepository.findSubscriptionByUserId(user.id);
    if (!existing || existing.plan === 'free' || existing.status === 'cancelled') {
      throw new AppError('You do not have an active paid subscription to cancel', 400);
    }

    if (existing.provider === 'stripe' && existing.providerSubscriptionId) {
      await paymentGateway.cancelStripeSubscription(existing.providerSubscriptionId, immediate);
    }

    if (immediate) {
      const subscription = await billingRepository.upsertSubscriptionByUserId(user.id, {
        plan: 'free',
        status: 'cancelled',
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
      });

      await billingRepository.recordWebhookEventIdempotent({
        provider: existing.provider,
        eventId: `cancel_${crypto.randomUUID()}`,
        eventType: 'cancelled',
        userId: user.id,
        payload: { immediate: true, previousPlan: existing.plan },
      });

      const transition = await planEnforcementService.applyPlanTransition(user.id, 'free');

      return {
        subscription,
        transition,
        message: 'Subscription cancelled immediately and downgraded to Free plan.',
      };
    }

    const subscription = await billingRepository.upsertSubscriptionByUserId(user.id, {
      cancelAtPeriodEnd: true,
    });

    return {
      subscription,
      transition: null,
      message: 'Subscription scheduled to cancel at the end of the current billing period.',
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('billingService.cancelSubscription failed:', error.message);
    }
    throw error;
  }
}

module.exports = {
  getPlansCatalog,
  getBillingSummary,
  startCheckout,
  handleIncomingWebhook,
  simulateMockCheckoutEvent,
  verifyStripeCheckoutSession,
  changePlan,
  cancelSubscription,
};
