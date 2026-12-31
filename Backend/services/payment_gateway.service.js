const crypto = require('crypto');
const Stripe = require('stripe');
const envConfig = require('../configs/env_config');
const { AppError } = require('../configs/error_handler');
const { getPlanConfig } = require('../configs/plans');

let stripeClient = null;

function getActiveProvider() {
  try {
    if (envConfig.billing.provider === 'mock') {
      return 'mock';
    }
    if (envConfig.billing.provider === 'stripe') {
      return 'stripe';
    }
    return envConfig.billing.stripeSecretKey ? 'stripe' : 'mock';
  } catch (error) {
    console.error('paymentGateway.getActiveProvider failed:', error.message);
    throw error;
  }
}

function getStripeClient() {
  try {
    if (!envConfig.billing.stripeSecretKey) {
      throw new AppError(
        'Stripe is selected as billing provider, but STRIPE_SECRET_KEY is not configured in .env.',
        503
      );
    }
    if (!stripeClient) {
      stripeClient = new Stripe(envConfig.billing.stripeSecretKey);
    }
    return stripeClient;
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('paymentGateway.getStripeClient failed:', error.message);
    }
    throw error;
  }
}

function getStripePriceId(planKey) {
  try {
    if (planKey === 'pro' && envConfig.billing.stripeProPriceId) {
      return envConfig.billing.stripeProPriceId;
    }
    if (planKey === 'business' && envConfig.billing.stripeBusinessPriceId) {
      return envConfig.billing.stripeBusinessPriceId;
    }
    return null;
  } catch (error) {
    console.error('paymentGateway.getStripePriceId failed:', error.message);
    throw error;
  }
}

function signMockPayload(rawBodyString) {
  try {
    return crypto
      .createHmac('sha256', envConfig.billing.mockWebhookSecret)
      .update(rawBodyString)
      .digest('hex');
  } catch (error) {
    console.error('paymentGateway.signMockPayload failed:', error.message);
    throw error;
  }
}

function verifyMockSignature(rawBodyBuffer, signatureHeader) {
  try {
    if (!signatureHeader || typeof signatureHeader !== 'string') {
      throw new AppError('Missing mock webhook signature header', 401);
    }
    const bodyString = Buffer.isBuffer(rawBodyBuffer)
      ? rawBodyBuffer.toString('utf8')
      : String(rawBodyBuffer || '');
    const expected = signMockPayload(bodyString);

    const expectedBuf = Buffer.from(expected, 'utf8');
    const actualBuf = Buffer.from(signatureHeader.trim(), 'utf8');

    if (
      expectedBuf.length !== actualBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, actualBuf)
    ) {
      throw new AppError('Invalid mock webhook signature', 401);
    }

    return JSON.parse(bodyString);
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('paymentGateway.verifyMockSignature failed:', error.message);
      throw new AppError('Invalid mock webhook payload', 400);
    }
    throw error;
  }
}

async function createCheckoutSession({ user, planKey, successUrl, cancelUrl }) {
  try {
    const plan = getPlanConfig(planKey);
    if (!plan || plan.key === 'free') {
      throw new AppError('Checkout is only required for paid plans (pro or business)', 400);
    }

    const provider = getActiveProvider();

    if (provider === 'mock') {
      const sessionId = `mock_cs_${crypto.randomUUID()}`;
      return {
        provider: 'mock',
        sessionId,
        checkoutUrl: null,
        plan: plan.key,
        amountUsd: plan.priceMonthlyUsd,
      };
    }

    const stripe = getStripeClient();
    const configuredPriceId = getStripePriceId(plan.key);

    const lineItem = configuredPriceId
      ? { price: configuredPriceId, quantity: 1 }
      : {
          price_data: {
            currency: 'usd',
            product_data: {
              name: `FlowPilot ${plan.name} Plan`,
              description: plan.features.join(' | '),
            },
            unit_amount: plan.priceMonthlyUsd * 100,
            recurring: { interval: 'month' },
          },
          quantity: 1,
        };

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer_email: user.email,
      client_reference_id: String(user.id),
      line_items: [lineItem],
      metadata: {
        userId: String(user.id),
        plan: plan.key,
      },
      subscription_data: {
        metadata: {
          userId: String(user.id),
          plan: plan.key,
        },
      },
      success_url: successUrl,
      cancel_url: cancelUrl,
    });

    return {
      provider: 'stripe',
      sessionId: session.id,
      checkoutUrl: session.url,
      plan: plan.key,
      amountUsd: plan.priceMonthlyUsd,
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('paymentGateway.createCheckoutSession failed:', error.message);
      throw new AppError(error.message || 'Failed to create checkout session', 502);
    }
    throw error;
  }
}

async function retrieveStripeCheckoutSession(sessionId) {
  try {
    const stripe = getStripeClient();
    return await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ['subscription'],
    });
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('paymentGateway.retrieveStripeCheckoutSession failed:', error.message);
      throw new AppError('Unable to verify Stripe checkout session', 400);
    }
    throw error;
  }
}

async function cancelStripeSubscription(providerSubscriptionId, immediate = false) {
  try {
    const stripe = getStripeClient();
    if (immediate) {
      return await stripe.subscriptions.cancel(providerSubscriptionId);
    }
    return await stripe.subscriptions.update(providerSubscriptionId, {
      cancel_at_period_end: true,
    });
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('paymentGateway.cancelStripeSubscription failed:', error.message);
      throw new AppError('Unable to cancel Stripe subscription', 502);
    }
    throw error;
  }
}

function mapStripePlanFromSubscription(stripeSub) {
  try {
    const metaPlan = stripeSub?.metadata?.plan;
    if (metaPlan && getPlanConfig(metaPlan)) {
      return metaPlan;
    }
    const priceId = stripeSub?.items?.data?.[0]?.price?.id;
    if (priceId && priceId === envConfig.billing.stripeProPriceId) return 'pro';
    if (priceId && priceId === envConfig.billing.stripeBusinessPriceId) return 'business';
    const unitAmount = stripeSub?.items?.data?.[0]?.price?.unit_amount;
    if (unitAmount === 4900) return 'business';
    if (unitAmount === 1900) return 'pro';
    return 'pro';
  } catch (error) {
    console.error('paymentGateway.mapStripePlanFromSubscription failed:', error.message);
    return 'pro';
  }
}

function normalizeWebhookEvent({ rawBody, headers }) {
  try {
    const stripeSignature = headers['stripe-signature'];
    const mockSignature = headers['x-mock-signature'];

    if (stripeSignature) {
      if (!envConfig.billing.stripeWebhookSecret) {
        throw new AppError('STRIPE_WEBHOOK_SECRET is not configured on the server', 503);
      }
      const stripe = getStripeClient();
      let stripeEvent;
      try {
        stripeEvent = stripe.webhooks.constructEvent(
          rawBody,
          stripeSignature,
          envConfig.billing.stripeWebhookSecret
        );
      } catch (err) {
        throw new AppError(`Invalid Stripe webhook signature: ${err.message}`, 400);
      }

      return normalizeStripeEvent(stripeEvent);
    }

    if (mockSignature) {
      const parsed = verifyMockSignature(rawBody, mockSignature);
      return {
        provider: 'mock',
        eventId: parsed.eventId,
        eventType: parsed.eventType,
        userId: parsed.userId,
        plan: parsed.plan,
        providerCustomerId: parsed.providerCustomerId || null,
        providerSubscriptionId: parsed.providerSubscriptionId || null,
        currentPeriodEnd: parsed.currentPeriodEnd ? new Date(parsed.currentPeriodEnd) : null,
        cancelAtPeriodEnd: Boolean(parsed.cancelAtPeriodEnd),
        rawPayload: parsed,
      };
    }

    throw new AppError('Missing payment gateway webhook signature', 401);
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('paymentGateway.normalizeWebhookEvent failed:', error.message);
    }
    throw error;
  }
}

function normalizeStripeEvent(stripeEvent) {
  try {
    const obj = stripeEvent.data?.object || {};

    switch (stripeEvent.type) {
      case 'checkout.session.completed': {
        return {
          provider: 'stripe',
          eventId: stripeEvent.id,
          eventType: 'payment_success',
          userId: obj.metadata?.userId || obj.client_reference_id || null,
          plan: obj.metadata?.plan || 'pro',
          providerCustomerId: typeof obj.customer === 'string' ? obj.customer : obj.customer?.id || null,
          providerSubscriptionId:
            typeof obj.subscription === 'string' ? obj.subscription : obj.subscription?.id || null,
          currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          cancelAtPeriodEnd: false,
          rawPayload: stripeEvent,
        };
      }
      case 'invoice.payment_succeeded': {
        return {
          provider: 'stripe',
          eventId: stripeEvent.id,
          eventType: 'payment_success',
          userId: obj.subscription_details?.metadata?.userId || obj.metadata?.userId || null,
          plan: obj.subscription_details?.metadata?.plan || obj.metadata?.plan || null,
          providerCustomerId: typeof obj.customer === 'string' ? obj.customer : null,
          providerSubscriptionId:
            typeof obj.subscription === 'string'
              ? obj.subscription
              : obj.parent?.subscription_details?.subscription || null,
          currentPeriodEnd: obj.lines?.data?.[0]?.period?.end
            ? new Date(obj.lines.data[0].period.end * 1000)
            : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          cancelAtPeriodEnd: false,
          rawPayload: stripeEvent,
        };
      }
      case 'customer.subscription.updated': {
        const mappedStatus = obj.status === 'past_due' ? 'payment_failed' : 'plan_changed';
        return {
          provider: 'stripe',
          eventId: stripeEvent.id,
          eventType: mappedStatus,
          userId: obj.metadata?.userId || null,
          plan: mapStripePlanFromSubscription(obj),
          providerCustomerId: typeof obj.customer === 'string' ? obj.customer : null,
          providerSubscriptionId: obj.id || null,
          currentPeriodEnd: obj.current_period_end
            ? new Date(obj.current_period_end * 1000)
            : null,
          cancelAtPeriodEnd: Boolean(obj.cancel_at_period_end),
          rawPayload: stripeEvent,
        };
      }
      case 'customer.subscription.deleted': {
        return {
          provider: 'stripe',
          eventId: stripeEvent.id,
          eventType: 'cancelled',
          userId: obj.metadata?.userId || null,
          plan: 'free',
          providerCustomerId: typeof obj.customer === 'string' ? obj.customer : null,
          providerSubscriptionId: obj.id || null,
          currentPeriodEnd: null,
          cancelAtPeriodEnd: false,
          rawPayload: stripeEvent,
        };
      }
      case 'invoice.payment_failed': {
        return {
          provider: 'stripe',
          eventId: stripeEvent.id,
          eventType: 'payment_failed',
          userId: obj.subscription_details?.metadata?.userId || obj.metadata?.userId || null,
          plan: null,
          providerCustomerId: typeof obj.customer === 'string' ? obj.customer : null,
          providerSubscriptionId:
            typeof obj.subscription === 'string'
              ? obj.subscription
              : obj.parent?.subscription_details?.subscription || null,
          currentPeriodEnd: null,
          cancelAtPeriodEnd: false,
          rawPayload: stripeEvent,
        };
      }
      default: {
        return {
          provider: 'stripe',
          eventId: stripeEvent.id,
          eventType: 'ignored',
          userId: null,
          plan: null,
          providerCustomerId: null,
          providerSubscriptionId: null,
          currentPeriodEnd: null,
          cancelAtPeriodEnd: false,
          rawPayload: stripeEvent,
        };
      }
    }
  } catch (error) {
    console.error('paymentGateway.normalizeStripeEvent failed:', error.message);
    throw error;
  }
}

module.exports = {
  getActiveProvider,
  signMockPayload,
  createCheckoutSession,
  retrieveStripeCheckoutSession,
  cancelStripeSubscription,
  normalizeWebhookEvent,
};
