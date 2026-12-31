import { apiRequest } from './apiClient';

export function getPlans(requestOptions = {}) {
  return apiRequest('/api/billing/plans', {
    method: 'GET',
    skipAuth: true,
    signal: requestOptions.signal,
  });
}

export function getSubscription(requestOptions = {}) {
  return apiRequest('/api/billing/subscription', {
    method: 'GET',
    signal: requestOptions.signal,
  });
}

export function createCheckout(plan) {
  return apiRequest('/api/billing/checkout', {
    method: 'POST',
    body: { plan },
  });
}

export function verifyCheckout(sessionId) {
  return apiRequest('/api/billing/checkout/verify', {
    method: 'POST',
    body: { sessionId },
  });
}

export function simulateMockWebhook({ sessionId, plan, eventType }) {
  return apiRequest('/api/billing/mock/simulate', {
    method: 'POST',
    body: { sessionId, plan, eventType },
  });
}

export function changePlan(plan) {
  return apiRequest('/api/billing/change-plan', {
    method: 'POST',
    body: { plan },
  });
}

export function cancelSubscription(immediate = false) {
  return apiRequest('/api/billing/cancel', {
    method: 'POST',
    body: { immediate },
  });
}
