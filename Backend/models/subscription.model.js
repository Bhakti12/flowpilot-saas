const mongoose = require('mongoose');

const subscriptionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    plan: {
      type: String,
      enum: ['free', 'pro', 'business'],
      default: 'free',
    },
    status: {
      type: String,
      enum: ['active', 'past_due', 'cancelled', 'incomplete'],
      default: 'active',
    },
    provider: {
      type: String,
      enum: ['stripe', 'razorpay', 'paypal', 'mock'],
      default: 'mock',
    },
    providerCustomerId: {
      type: String,
      default: null,
    },
    providerSubscriptionId: {
      type: String,
      default: null,
      index: true,
    },
    currentPeriodEnd: {
      type: Date,
      default: null,
    },
    cancelAtPeriodEnd: {
      type: Boolean,
      default: false,
    },
  },
  {
    collection: 'subscriptions',
    timestamps: true,
  }
);

const Subscription =
  mongoose.models.Subscription || mongoose.model('Subscription', subscriptionSchema);

module.exports = Subscription;
