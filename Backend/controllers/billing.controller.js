const { sendSuccess } = require('../configs/response');
const billingService = require('../services/billing.service');

async function getPlans(_req, res, next) {
  try {
    const catalog = await billingService.getPlansCatalog();
    return sendSuccess(res, {
      message: 'Subscription plans fetched successfully',
      data: catalog,
    });
  } catch (error) {
    return next(error);
  }
}

async function getSubscription(req, res, next) {
  try {
    const summary = await billingService.getBillingSummary(req.user.id, req.user);
    return sendSuccess(res, {
      message: 'Subscription details fetched successfully',
      data: summary,
    });
  } catch (error) {
    return next(error);
  }
}

async function createCheckout(req, res, next) {
  try {
    const result = await billingService.startCheckout({
      user: req.user,
      planKey: req.body.plan,
    });
    return sendSuccess(res, {
      statusCode: 201,
      message: 'Checkout session initialized',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

async function verifyCheckout(req, res, next) {
  try {
    const result = await billingService.verifyStripeCheckoutSession({
      user: req.user,
      sessionId: req.body.sessionId,
    });
    return sendSuccess(res, {
      message: 'Checkout verified and subscription synced',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

async function simulateMockWebhook(req, res, next) {
  try {
    const result = await billingService.simulateMockCheckoutEvent({
      user: req.user,
      sessionId: req.body.sessionId,
      planKey: req.body.plan,
      eventType: req.body.eventType,
    });
    return sendSuccess(res, {
      message: `Billing event (${req.body.eventType}) processed`,
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

async function changePlan(req, res, next) {
  try {
    const result = await billingService.changePlan({
      user: req.user,
      targetPlanKey: req.body.plan,
    });
    return sendSuccess(res, {
      message: result.message || 'Plan updated successfully',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

async function cancelSubscription(req, res, next) {
  try {
    const result = await billingService.cancelSubscription({
      user: req.user,
      immediate: Boolean(req.body?.immediate),
    });
    return sendSuccess(res, {
      message: result.message,
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

async function handleWebhook(req, res, next) {
  try {
    const result = await billingService.handleIncomingWebhook({
      rawBody: req.body,
      headers: req.headers,
    });
    return sendSuccess(res, {
      message: result.duplicate ? 'Webhook event already processed' : 'Webhook processed',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getPlans,
  getSubscription,
  createCheckout,
  verifyCheckout,
  simulateMockWebhook,
  changePlan,
  cancelSubscription,
  handleWebhook,
};
