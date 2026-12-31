const express = require('express');
const billingController = require('../controllers/billing.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const {
  validateCheckout,
  validateVerifyCheckout,
  validateMockSimulate,
  validateCancelSubscription,
} = require('../validations/billing.validation');

const billingRouter = express.Router();

billingRouter.get('/plans', billingController.getPlans);
billingRouter.get('/subscription', authenticate, billingController.getSubscription);
billingRouter.post('/checkout', authenticate, validateCheckout, billingController.createCheckout);
billingRouter.post(
  '/checkout/verify',
  authenticate,
  validateVerifyCheckout,
  billingController.verifyCheckout
);
billingRouter.post(
  '/mock/simulate',
  authenticate,
  validateMockSimulate,
  billingController.simulateMockWebhook
);
billingRouter.post('/change-plan', authenticate, validateCheckout, billingController.changePlan);
billingRouter.post(
  '/cancel',
  authenticate,
  validateCancelSubscription,
  billingController.cancelSubscription
);

module.exports = billingRouter;
