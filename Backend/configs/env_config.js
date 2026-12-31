const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const envConfig = Object.freeze({
  port: Number(process.env.PORT) || 5000,
  mongodbUrl: process.env.MONGODB_URL || '',
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET || 'dev-flowpilot-access-secret',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  refreshTokenExpiresDays: Number(process.env.REFRESH_TOKEN_EXPIRES_DAYS) || 7,
  resetTokenExpiresMinutes: Number(process.env.RESET_TOKEN_EXPIRES_MINUTES) || 15,
  bcryptSaltRounds: Number(process.env.BCRYPT_SALT_ROUNDS) || 10,
  cookieSecure: process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production',
  smtp: Object.freeze({
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || process.env.SMTP_USER || 'no-reply@flowpilot.com',
  }),
  billing: Object.freeze({
    provider: (process.env.BILLING_PROVIDER || 'auto').toLowerCase(),
    stripeSecretKey: process.env.STRIPE_SECRET_KEY || '',
    stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
    stripeProPriceId: process.env.STRIPE_PRO_PRICE_ID || '',
    stripeBusinessPriceId: process.env.STRIPE_BUSINESS_PRICE_ID || '',
    mockWebhookSecret: process.env.MOCK_BILLING_WEBHOOK_SECRET || 'flowpilot_mock_webhook_secret',
  }),
  audit: Object.freeze({
    pageSpeedApiKey: process.env.PAGESPEED_API_KEY || '',
    userAgent: process.env.CRAWLER_USER_AGENT || 'FlowPilotAuditBot/1.0 (+https://flowpilot.app)',
    timeoutMs: Number(process.env.CRAWL_TIMEOUT_MS) || 10000,
    maxInternalPages: 5,
    workerEnabled: process.env.AUDIT_WORKER_ENABLED !== 'false',
  }),
  ai: Object.freeze({
    provider: (process.env.AI_PROVIDER || 'auto').toLowerCase(),
    openRouterApiKey: process.env.OPENROUTER_API_KEY || '',
    openRouterModel: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free',
    groqApiKey: process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
    ollamaModel: process.env.OLLAMA_MODEL || 'llama3.2',
  }),
});

module.exports = envConfig;
