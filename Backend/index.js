const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');
const envConfig = require('./configs/env_config');
const connectMongoDB = require('./configs/mongodb_connection');
const { ensureDefaultAdmin } = require('./configs/seed_admin');
const { sendSuccess } = require('./configs/response');
const { notFoundHandler, errorHandler } = require('./configs/error_handler');
const { setupSwagger } = require('./configs/swagger');
const authRouter = require('./routers/auth.router');
const adminRouter = require('./routers/admin.router');
const billingRouter = require('./routers/billing.router');
const websiteRouter = require('./routers/website.router');
const billingController = require('./controllers/billing.controller');
const auditJobService = require('./services/audit_job.service');

const app = express();

const allowedOrigins = new Set(
  [envConfig.clientUrl, ...(envConfig.isProduction ? [] : ['http://localhost:5173', 'http://127.0.0.1:5173'])]
    .flatMap((value) => String(value || '').split(','))
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

app.use(
  cors({
    origin(origin, callback) {
      const normalizedOrigin = origin ? origin.replace(/\/+$/, '') : '';
      if (!normalizedOrigin || allowedOrigins.has(normalizedOrigin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);
app.post('/api/billing/webhook', express.raw({ type: 'application/json' }), billingController.handleWebhook);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

setupSwagger(app);

app.get('/health', (_req, res) => {
  return sendSuccess(res, {
    message: 'Server is healthy',
    data: {
      environment: envConfig.nodeEnv,
      uptime: process.uptime(),
    },
  });
});

app.use('/api/auth', authRouter);
app.use('/api/admin', adminRouter);
app.use('/api/billing', billingRouter);
app.use('/api/websites', websiteRouter);

app.use(notFoundHandler);
app.use(errorHandler);

let httpServer = null;

async function shutdown(signal) {
  console.log(`Received ${signal}. Shutting down gracefully...`);
  try {
    auditJobService.stopBackgroundScheduler();
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  } catch (error) {
    console.error('Error during graceful shutdown:', error.message);
  } finally {
    process.exit(0);
  }
}

async function startServer() {
  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled Promise Rejection:', reason);
  });

  process.on('uncaughtException', (error) => {
    console.error('Uncaught Exception:', error);
    shutdown('uncaughtException');
  });

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  try {
    await connectMongoDB();
    await ensureDefaultAdmin();
    auditJobService.startBackgroundScheduler();
    httpServer = app.listen(envConfig.port, () => {
      console.log(`Server running on port ${envConfig.port} (${envConfig.nodeEnv})`);
    });
  } catch (error) {
    console.error('Failed to initialize backend:', error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = app;
