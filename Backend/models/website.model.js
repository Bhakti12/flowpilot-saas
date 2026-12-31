const mongoose = require('mongoose');

const websiteSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    url: {
      type: String,
      required: true,
      trim: true,
    },
    domain: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    name: {
      type: String,
      trim: true,
      default: '',
    },
    schedule: {
      type: String,
      enum: ['daily', 'hourly', '15m'],
      default: 'daily',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    pausedReason: {
      type: String,
      enum: [null, 'user', 'plan_downgrade', 'admin'],
      default: null,
    },
    lastVerifiedAt: {
      type: Date,
      default: null,
    },
    nextRunAt: {
      type: Date,
      default: Date.now,
    },
    lastRunAt: {
      type: Date,
      default: null,
    },
    lastScore: {
      type: Number,
      min: 0,
      max: 100,
      default: null,
    },
    lastRunStatus: {
      type: String,
      enum: ['pending', 'running', 'completed', 'failed'],
      default: 'pending',
    },
  },
  {
    collection: 'websites',
    timestamps: true,
  }
);

websiteSchema.index({ userId: 1, url: 1 }, { unique: true });
websiteSchema.index({ userId: 1, isActive: 1 });
websiteSchema.index({ isActive: 1, nextRunAt: 1 });

const Website = mongoose.models.Website || mongoose.model('Website', websiteSchema);

module.exports = Website;
