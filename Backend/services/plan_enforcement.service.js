const { AppError } = require('../configs/error_handler');
const { getPlanConfig, isScheduleAllowedForPlan } = require('../configs/plans');
const billingRepository = require('../repositories/billing.repository');

async function getEffectivePlan(userId, fallbackPlan = 'free') {
  try {
    const subscription = await billingRepository.findSubscriptionByUserId(userId);
    if (!subscription || subscription.status === 'cancelled') {
      return getPlanConfig('free');
    }
    if (subscription.status === 'past_due') {
      return getPlanConfig(subscription.plan) || getPlanConfig(fallbackPlan);
    }
    return getPlanConfig(subscription.plan) || getPlanConfig(fallbackPlan);
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('planEnforcementService.getEffectivePlan failed:', error.message);
    }
    throw error;
  }
}

async function assertCanAddWebsite(userId, planKey) {
  try {
    const plan = getPlanConfig(planKey);
    if (!plan) {
      throw new AppError('Invalid subscription plan', 400);
    }

    if (plan.maxWebsites === null) {
      return { allowed: true, plan };
    }

    const counts = await billingRepository.countWebsitesByUser(userId);
    if (counts.active >= plan.maxWebsites) {
      throw new AppError(
        `Your ${plan.name} plan allows up to ${plan.maxWebsites} active website(s). Upgrade your plan to add more.`,
        403
      );
    }

    return { allowed: true, plan, activeCount: counts.active };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('planEnforcementService.assertCanAddWebsite failed:', error.message);
    }
    throw error;
  }
}

function assertScheduleAllowed(planKey, schedule) {
  try {
    const plan = getPlanConfig(planKey);
    if (!plan) {
      throw new AppError('Invalid subscription plan', 400);
    }

    if (!isScheduleAllowedForPlan(plan.key, schedule)) {
      throw new AppError(
        `Schedule "${schedule}" is not allowed on the ${plan.name} plan (shortest allowed: ${plan.shortestSchedule}).`,
        403
      );
    }

    return true;
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('planEnforcementService.assertScheduleAllowed failed:', error.message);
    }
    throw error;
  }
}

function assertCanUseAiSuggestions(planKey) {
  try {
    const plan = getPlanConfig(planKey);
    if (!plan || !plan.aiSuggestions) {
      throw new AppError(
        'AI suggestions are only available on Pro and Business plans.',
        403
      );
    }
    return true;
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('planEnforcementService.assertCanUseAiSuggestions failed:', error.message);
    }
    throw error;
  }
}

function getQueuePriority(planKey) {
  try {
    const plan = getPlanConfig(planKey);
    return plan ? plan.queuePriority : 1;
  } catch (error) {
    console.error('planEnforcementService.getQueuePriority failed:', error.message);
    throw error;
  }
}

async function applyPlanTransition(userId, newPlanKey) {
  try {
    const newPlan = getPlanConfig(newPlanKey);
    if (!newPlan) {
      throw new AppError('Invalid target plan', 400);
    }

    await billingRepository.updateUserPlanById(userId, newPlan.key);

    let pausedCount = 0;
    let reactivatedCount = 0;

    const activeWebsites = await billingRepository.findActiveWebsitesOrdered(userId);

    if (newPlan.maxWebsites !== null && activeWebsites.length > newPlan.maxWebsites) {
      const excessIds = activeWebsites.slice(newPlan.maxWebsites).map((site) => site._id);
      const pauseResult = await billingRepository.pauseExcessWebsites(excessIds);
      pausedCount = pauseResult.modifiedCount || excessIds.length;
    } else {
      const pausedWebsites = await billingRepository.findDowngradePausedWebsitesOrdered(userId);
      if (pausedWebsites.length > 0) {
        const capacity =
          newPlan.maxWebsites === null
            ? pausedWebsites.length
            : Math.max(0, newPlan.maxWebsites - activeWebsites.length);
        if (capacity > 0) {
          const toReactivate = pausedWebsites.slice(0, capacity).map((site) => site._id);
          const reactivateResult = await billingRepository.reactivateWebsites(toReactivate);
          reactivatedCount = reactivateResult.modifiedCount || toReactivate.length;
        }
      }
    }

    const clampResult = await billingRepository.clampSchedulesForUser(
      userId,
      newPlan.allowedSchedules,
      newPlan.shortestSchedule
    );
    const clampedSchedulesCount = clampResult.modifiedCount || 0;

    return {
      plan: newPlan.key,
      pausedCount,
      reactivatedCount,
      clampedSchedulesCount,
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('planEnforcementService.applyPlanTransition failed:', error.message);
    }
    throw error;
  }
}

module.exports = {
  getEffectivePlan,
  assertCanAddWebsite,
  assertScheduleAllowed,
  assertCanUseAiSuggestions,
  getQueuePriority,
  applyPlanTransition,
};
