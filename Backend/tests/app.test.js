const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const mongoose = require('mongoose');
const envConfig = require('../configs/env_config');
const { sendSuccess, sendError } = require('../configs/response');
const { AppError, asyncHandler, notFoundHandler, errorHandler } = require('../configs/error_handler');
const { setupSwagger, buildOpenApiSpec } = require('../configs/swagger');
const {
  User,
  RefreshToken,
  PasswordResetToken,
  Subscription,
  WebhookEvent,
  Website,
  AuditRun,
} = require('../models');

function createMockRes() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test('envConfig is frozen and exposes expected keys', () => {
  assert.equal(Object.isFrozen(envConfig), true);
  assert.equal(typeof envConfig.port, 'number');
  assert.equal(typeof envConfig.nodeEnv, 'string');
  assert.equal(typeof envConfig.isProduction, 'boolean');
});

test('sendSuccess returns standardized success payload', () => {
  const res = createMockRes();
  sendSuccess(res, { statusCode: 201, message: 'Created', data: { id: 1 } });

  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body, {
    success: true,
    statusCode: 201,
    message: 'Created',
    data: { id: 1 },
  });
});

test('sendError returns standardized error payload', () => {
  const res = createMockRes();
  sendError(res, { statusCode: 400, message: 'Bad Request', errors: [{ field: 'email' }] });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    success: false,
    statusCode: 400,
    message: 'Bad Request',
    errors: [{ field: 'email' }],
  });
});

test('notFoundHandler and errorHandler format 404 AppError', () => {
  const res = createMockRes();
  notFoundHandler({ method: 'GET', originalUrl: '/unknown' }, res, (err) => {
    errorHandler(err, {}, res, () => {});
  });

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.success, false);
  assert.equal(res.body.statusCode, 404);
  assert.equal(res.body.message, 'Route not found: GET /unknown');
});

test('errorHandler preserves AppError statusCode and errors', () => {
  const res = createMockRes();
  const err = new AppError('Forbidden', 403, [{ reason: 'role' }]);

  errorHandler(err, {}, res, () => {});

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.success, false);
  assert.equal(res.body.message, 'Forbidden');
  assert.deepEqual(res.body.errors, [{ reason: 'role' }]);
});

test('errorHandler normalizes duplicate key error to 409', () => {
  const res = createMockRes();
  const duplicateErr = Object.assign(new Error('Duplicate'), {
    code: 11000,
    keyValue: { email: 'a@b.com' },
  });

  errorHandler(duplicateErr, {}, res, () => {});

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.success, false);
  assert.equal(res.body.message, 'Duplicate value for email');
});

test('errorHandler normalizes JWT, DB network, and payload errors and guards headersSent', async () => {
  const resJwt = createMockRes();
  errorHandler(Object.assign(new Error('expired'), { name: 'TokenExpiredError' }), {}, resJwt, () => {});
  assert.equal(resJwt.statusCode, 401);

  const resDb = createMockRes();
  errorHandler(Object.assign(new Error('down'), { name: 'MongoNetworkError' }), {}, resDb, () => {});
  assert.equal(resDb.statusCode, 503);

  const resLarge = createMockRes();
  errorHandler(Object.assign(new Error('large'), { type: 'entity.too.large' }), {}, resLarge, () => {});
  assert.equal(resLarge.statusCode, 413);

  let forwardedToExpress = null;
  errorHandler(
    new Error('already sent'),
    {},
    { headersSent: true },
    (err) => {
      forwardedToExpress = err;
    }
  );
  assert.equal(forwardedToExpress.message, 'already sent');

  let caughtAsync = null;
  await asyncHandler(async () => {
    throw new AppError('Boom', 422);
  })({}, {}, (err) => {
    caughtAsync = err;
  });
  assert.equal(caughtAsync.statusCode, 422);
});

test('buildOpenApiSpec automatically discovers Express routes and params', () => {
  const app = express();
  setupSwagger(app);

  const router = express.Router();
  router.get('/', () => {});
  router.post('/:itemId', () => {});
  app.use('/api/v1/items', router);
  app.get('/health', () => {});

  const spec = buildOpenApiSpec(app);

  assert.ok(spec.paths['/health'].get);
  assert.ok(spec.paths['/api/v1/items'].get);
  assert.ok(spec.paths['/api/v1/items/{itemId}'].post);
  assert.equal(spec.paths['/api/v1/items/{itemId}'].post.parameters[0].name, 'itemId');
  assert.equal(spec.paths['/api-docs'], undefined);
  assert.equal(spec.paths['/api-docs.json'], undefined);
});

test('Mongoose models expose expected collection names and defaults', async () => {
  assert.equal(User.collection.name, 'users');
  assert.equal(RefreshToken.collection.name, 'refresh_tokens');
  assert.equal(PasswordResetToken.collection.name, 'password_reset_tokens');
  assert.equal(Subscription.collection.name, 'subscriptions');
  assert.equal(WebhookEvent.collection.name, 'webhook_events');
  assert.equal(Website.collection.name, 'websites');
  assert.equal(AuditRun.collection.name, 'audit_runs');

  const user = new User({
    name: 'Test User',
    email: 'TEST@EXAMPLE.COM',
    passwordHash: 'hashed',
  });
  await user.validate();
  assert.equal(user.email, 'test@example.com');
  assert.equal(user.role, 'user');
  assert.equal(user.currentPlan, 'free');

  const website = new Website({
    userId: new mongoose.Types.ObjectId(),
    url: 'https://example.com',
    domain: 'example.com',
  });
  await website.validate();
  assert.equal(website.schedule, 'daily');
  assert.equal(website.isActive, true);

  const invalidWebsite = new Website({
    userId: new mongoose.Types.ObjectId(),
    url: 'https://example.com',
    domain: 'example.com',
    schedule: 'every-second',
  });
  await assert.rejects(() => invalidWebsite.validate());

  const run = new AuditRun({
    websiteId: website._id,
    userId: user._id,
    idempotencyKey: 'site:2026-12-31T12',
    report: {
      overallScore: 88,
      categoryScores: { performance: 90, seo: 85, accessibility: 88, bestPractices: 89 },
    },
    aiSuggestions: {
      status: 'completed',
      model: 'openrouter/free',
      recommendations: { seo: ['Add canonical tag'] },
    },
  });
  await run.validate();
  assert.equal(run.status, 'queued');
  assert.equal(run.report.overallScore, 88);
});
