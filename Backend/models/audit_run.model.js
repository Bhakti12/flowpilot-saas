const mongoose = require('mongoose');

const crawledPageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    statusCode: { type: Number, default: null },
    responseTimeMs: { type: Number, default: null },
    pageSizeBytes: { type: Number, default: null },
    title: { type: String, default: '' },
    metaDescription: { type: String, default: '' },
    headings: {
      h1Count: { type: Number, default: 0 },
      h2Count: { type: Number, default: 0 },
    },
    missingAltCount: { type: Number, default: 0 },
    internalLinksSample: { type: [String], default: [] },
  },
  { _id: false }
);

const issueSchema = new mongoose.Schema(
  {
    category: {
      type: String,
      enum: ['performance', 'seo', 'accessibility', 'content', 'security'],
      required: true,
    },
    severity: {
      type: String,
      enum: ['low', 'medium', 'high', 'critical'],
      required: true,
    },
    code: { type: String, required: true },
    message: { type: String, required: true },
    url: { type: String, default: '' },
  },
  { _id: false }
);

const reportSchema = new mongoose.Schema(
  {
    overallScore: { type: Number, min: 0, max: 100, required: true },
    categoryScores: {
      performance: { type: Number, min: 0, max: 100, default: 0 },
      seo: { type: Number, min: 0, max: 100, default: 0 },
      accessibility: { type: Number, min: 0, max: 100, default: 0 },
      bestPractices: { type: Number, min: 0, max: 100, default: 0 },
    },
    siteChecks: {
      https: { type: Boolean, default: false },
      statusCode: { type: Number, default: null },
      responseTimeMs: { type: Number, default: null },
      pageSizeBytes: { type: Number, default: null },
      robotsTxtFound: { type: Boolean, default: false },
      sitemapXmlFound: { type: Boolean, default: false },
      structuredDataFound: { type: Boolean, default: false },
    },
    pagesCrawled: { type: [crawledPageSchema], default: [] },
    coreWebVitals: { type: mongoose.Schema.Types.Mixed, default: null },
    issues: { type: [issueSchema], default: [] },
  },
  { _id: false }
);

const aiSuggestionsSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ['skipped', 'pending', 'completed', 'failed'],
      default: 'pending',
    },
    model: { type: String, default: '' },
    summary: { type: String, default: '' },
    recommendations: {
      seo: { type: [String], default: [] },
      speed: { type: [String], default: [] },
      accessibility: { type: [String], default: [] },
      content: { type: [String], default: [] },
    },
    generatedAt: { type: Date, default: null },
  },
  { _id: false }
);

const auditRunSchema = new mongoose.Schema(
  {
    websiteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Website',
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
    },
    priority: {
      type: Number,
      default: 1,
    },
    status: {
      type: String,
      enum: ['queued', 'running', 'completed', 'failed'],
      default: 'queued',
    },
    lockUntil: {
      type: Date,
      default: null,
    },
    attemptCount: {
      type: Number,
      default: 0,
    },
    maxAttempts: {
      type: Number,
      default: 3,
    },
    nextRetryAt: {
      type: Date,
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    failureReason: {
      type: String,
      default: null,
    },
    report: {
      type: reportSchema,
      default: null,
    },
    aiSuggestions: {
      type: aiSuggestionsSchema,
      default: null,
    },
  },
  {
    collection: 'audit_runs',
    timestamps: true,
  }
);

auditRunSchema.index({ websiteId: 1, createdAt: -1 });
auditRunSchema.index({ userId: 1, createdAt: -1 });
auditRunSchema.index({ status: 1, priority: -1, nextRetryAt: 1 });

const AuditRun = mongoose.models.AuditRun || mongoose.model('AuditRun', auditRunSchema);

module.exports = AuditRun;
