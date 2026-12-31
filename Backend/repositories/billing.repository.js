const { Subscription, WebhookEvent, User, Website } = require('../models');

async function findSubscriptionByUserId(userId) {
  try {
    return await Subscription.findOne({ userId });
  } catch (error) {
    console.error('billingRepository.findSubscriptionByUserId failed:', error.message);
    throw error;
  }
}

async function findSubscriptionByProviderSubId(providerSubscriptionId) {
  try {
    return await Subscription.findOne({ providerSubscriptionId });
  } catch (error) {
    console.error('billingRepository.findSubscriptionByProviderSubId failed:', error.message);
    throw error;
  }
}

async function upsertSubscriptionByUserId(userId, updateFields) {
  try {
    return await Subscription.findOneAndUpdate(
      { userId },
      { $set: updateFields },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );
  } catch (error) {
    console.error('billingRepository.upsertSubscriptionByUserId failed:', error.message);
    throw error;
  }
}

async function updateUserPlanById(userId, planKey) {
  try {
    return await User.findByIdAndUpdate(
      userId,
      { $set: { currentPlan: planKey } },
      { returnDocument: 'after' }
    );
  } catch (error) {
    console.error('billingRepository.updateUserPlanById failed:', error.message);
    throw error;
  }
}

async function recordWebhookEventIdempotent({ provider, eventId, eventType, userId, payload }) {
  try {
    const record = await WebhookEvent.create({
      provider,
      eventId,
      eventType,
      userId: userId || null,
      payload,
      processedAt: new Date(),
    });
    return { duplicate: false, record };
  } catch (error) {
    if (error && error.code === 11000) {
      return { duplicate: true, record: null };
    }
    console.error('billingRepository.recordWebhookEventIdempotent failed:', error.message);
    throw error;
  }
}

async function listUserWebhookEvents(userId, limit = 10) {
  try {
    return await WebhookEvent.find({ userId })
      .sort({ processedAt: -1 })
      .limit(limit)
      .select('provider eventId eventType processedAt')
      .lean();
  } catch (error) {
    console.error('billingRepository.listUserWebhookEvents failed:', error.message);
    throw error;
  }
}

async function countWebsitesByUser(userId) {
  try {
    const [active, pausedByDowngrade, total] = await Promise.all([
      Website.countDocuments({ userId, isActive: true }),
      Website.countDocuments({ userId, isActive: false, pausedReason: 'plan_downgrade' }),
      Website.countDocuments({ userId }),
    ]);
    return { active, pausedByDowngrade, total };
  } catch (error) {
    console.error('billingRepository.countWebsitesByUser failed:', error.message);
    throw error;
  }
}

async function findActiveWebsitesOrdered(userId) {
  try {
    return await Website.find({ userId, isActive: true }).sort({ createdAt: 1 }).select('_id schedule').lean();
  } catch (error) {
    console.error('billingRepository.findActiveWebsitesOrdered failed:', error.message);
    throw error;
  }
}

async function findDowngradePausedWebsitesOrdered(userId) {
  try {
    return await Website.find({ userId, isActive: false, pausedReason: 'plan_downgrade' })
      .sort({ createdAt: 1 })
      .select('_id schedule')
      .lean();
  } catch (error) {
    console.error('billingRepository.findDowngradePausedWebsitesOrdered failed:', error.message);
    throw error;
  }
}

async function pauseExcessWebsites(websiteIds) {
  try {
    if (!websiteIds.length) {
      return { modifiedCount: 0 };
    }
    return await Website.updateMany(
      { _id: { $in: websiteIds } },
      { $set: { isActive: false, pausedReason: 'plan_downgrade' } }
    );
  } catch (error) {
    console.error('billingRepository.pauseExcessWebsites failed:', error.message);
    throw error;
  }
}

async function reactivateWebsites(websiteIds) {
  try {
    if (!websiteIds.length) {
      return { modifiedCount: 0 };
    }
    return await Website.updateMany(
      { _id: { $in: websiteIds } },
      { $set: { isActive: true, pausedReason: null } }
    );
  } catch (error) {
    console.error('billingRepository.reactivateWebsites failed:', error.message);
    throw error;
  }
}

async function clampSchedulesForUser(userId, allowedSchedules, fallbackSchedule) {
  try {
    return await Website.updateMany(
      { userId, isActive: true, schedule: { $nin: allowedSchedules } },
      { $set: { schedule: fallbackSchedule } }
    );
  } catch (error) {
    console.error('billingRepository.clampSchedulesForUser failed:', error.message);
    throw error;
  }
}

module.exports = {
  findSubscriptionByUserId,
  findSubscriptionByProviderSubId,
  upsertSubscriptionByUserId,
  updateUserPlanById,
  recordWebhookEventIdempotent,
  listUserWebhookEvents,
  countWebsitesByUser,
  findActiveWebsitesOrdered,
  findDowngradePausedWebsitesOrdered,
  pauseExcessWebsites,
  reactivateWebsites,
  clampSchedulesForUser,
};
