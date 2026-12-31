const PLANS = Object.freeze({
  free: Object.freeze({
    key: 'free',
    name: 'Free',
    priceMonthlyUsd: 0,
    maxWebsites: 1,
    shortestSchedule: 'daily',
    allowedSchedules: Object.freeze(['daily']),
    aiSuggestions: false,
    queuePriority: 1,
    features: Object.freeze([
      '1 active website',
      'Daily scheduled audits',
      'Structured audit report only',
    ]),
  }),
  pro: Object.freeze({
    key: 'pro',
    name: 'Pro',
    priceMonthlyUsd: 19,
    maxWebsites: 10,
    shortestSchedule: 'hourly',
    allowedSchedules: Object.freeze(['daily', 'hourly']),
    aiSuggestions: true,
    queuePriority: 5,
    features: Object.freeze([
      'Up to 10 active websites',
      'Hourly scheduled audits',
      'AI optimization suggestions',
    ]),
  }),
  business: Object.freeze({
    key: 'business',
    name: 'Business',
    priceMonthlyUsd: 49,
    maxWebsites: null,
    shortestSchedule: '15m',
    allowedSchedules: Object.freeze(['daily', 'hourly', '15m']),
    aiSuggestions: true,
    queuePriority: 10,
    features: Object.freeze([
      'Unlimited active websites',
      'Every 15 min scheduled audits',
      'AI suggestions + priority job queue',
    ]),
  }),
});

const PLAN_KEYS = Object.freeze(Object.keys(PLANS));

function getPlanConfig(planKey) {
  try {
    const normalized = String(planKey || 'free').toLowerCase();
    return PLANS[normalized] || null;
  } catch (error) {
    console.error('plans.getPlanConfig failed:', error.message);
    throw error;
  }
}

function listPlans() {
  try {
    return PLAN_KEYS.map((key) => PLANS[key]);
  } catch (error) {
    console.error('plans.listPlans failed:', error.message);
    throw error;
  }
}

function isScheduleAllowedForPlan(planKey, schedule) {
  try {
    const plan = getPlanConfig(planKey);
    if (!plan) {
      return false;
    }
    return plan.allowedSchedules.includes(schedule);
  } catch (error) {
    console.error('plans.isScheduleAllowedForPlan failed:', error.message);
    throw error;
  }
}

module.exports = {
  PLANS,
  PLAN_KEYS,
  getPlanConfig,
  listPlans,
  isScheduleAllowedForPlan,
};
