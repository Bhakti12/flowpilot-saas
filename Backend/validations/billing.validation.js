const { AppError } = require('../configs/error_handler');
const { PLAN_KEYS } = require('../configs/plans');

function validateCheckout(req, _res, next) {
  try {
    const { plan } = req.body || {};
    if (typeof plan !== 'string' || !PLAN_KEYS.includes(plan.trim().toLowerCase())) {
      return next(
        new AppError('Validation failed', 400, [
          { field: 'plan', message: `Plan must be one of: ${PLAN_KEYS.join(', ')}` },
        ])
      );
    }
    req.body.plan = plan.trim().toLowerCase();
    return next();
  } catch (error) {
    return next(error);
  }
}

function validateVerifyCheckout(req, _res, next) {
  try {
    const { sessionId } = req.body || {};
    if (typeof sessionId !== 'string' || sessionId.trim().length < 5) {
      return next(
        new AppError('Validation failed', 400, [
          { field: 'sessionId', message: 'A valid checkout sessionId is required' },
        ])
      );
    }
    req.body.sessionId = sessionId.trim();
    return next();
  } catch (error) {
    return next(error);
  }
}

function validateMockSimulate(req, _res, next) {
  try {
    const { sessionId, plan, eventType } = req.body || {};
    const errors = [];
    const allowedEvents = ['payment_success', 'plan_changed', 'cancelled', 'payment_failed'];

    if (typeof sessionId !== 'string' || sessionId.trim().length < 4) {
      errors.push({ field: 'sessionId', message: 'A valid sessionId is required' });
    }

    if (typeof eventType !== 'string' || !allowedEvents.includes(eventType.trim())) {
      errors.push({
        field: 'eventType',
        message: `eventType must be one of: ${allowedEvents.join(', ')}`,
      });
    }

    if (eventType !== 'cancelled' && (typeof plan !== 'string' || !PLAN_KEYS.includes(plan.trim().toLowerCase()))) {
      errors.push({
        field: 'plan',
        message: `plan must be one of: ${PLAN_KEYS.join(', ')}`,
      });
    }

    if (errors.length > 0) {
      return next(new AppError(errors[0].message, 400, errors));
    }

    req.body.sessionId = sessionId.trim();
    req.body.eventType = eventType.trim();
    if (typeof plan === 'string') {
      req.body.plan = plan.trim().toLowerCase();
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

function validateCancelSubscription(req, _res, next) {
  try {
    const { immediate } = req.body || {};
    if (immediate !== undefined && typeof immediate !== 'boolean') {
      return next(
        new AppError('Validation failed', 400, [
          { field: 'immediate', message: 'immediate must be a boolean' },
        ])
      );
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  validateCheckout,
  validateVerifyCheckout,
  validateMockSimulate,
  validateCancelSubscription,
};
