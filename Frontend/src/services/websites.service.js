import { apiRequest } from './apiClient';

export function listWebsites(requestOptions = {}) {
  return apiRequest('/api/websites', {
    method: 'GET',
    signal: requestOptions.signal,
  });
}

export function createWebsite(data) {
  return apiRequest('/api/websites', {
    method: 'POST',
    body: data,
  });
}

export function updateWebsite(websiteId, updates) {
  return apiRequest(`/api/websites/${websiteId}`, {
    method: 'PATCH',
    body: updates,
  });
}

export function deleteWebsite(websiteId) {
  return apiRequest(`/api/websites/${websiteId}`, {
    method: 'DELETE',
  });
}

export function getWebsiteDetail(websiteId, requestOptions = {}) {
  return apiRequest(`/api/websites/${websiteId}`, {
    method: 'GET',
    signal: requestOptions.signal,
  });
}

export function triggerAudit(websiteId) {
  return apiRequest(`/api/websites/${websiteId}/audit`, {
    method: 'POST',
  });
}

export function listAuditRuns(websiteId, params = {}, requestOptions = {}) {
  const searchParams = new URLSearchParams();
  if (params.page) searchParams.set('page', String(params.page));
  if (params.limit) searchParams.set('limit', String(params.limit));
  const query = searchParams.toString();
  const path = query
    ? `/api/websites/${websiteId}/runs?${query}`
    : `/api/websites/${websiteId}/runs`;

  return apiRequest(path, {
    method: 'GET',
    signal: requestOptions.signal,
  });
}

export function getAuditRun(websiteId, runId, requestOptions = {}) {
  return apiRequest(`/api/websites/${websiteId}/runs/${runId}`, {
    method: 'GET',
    signal: requestOptions.signal,
  });
}

export function generateAiSuggestions(websiteId, runId) {
  return apiRequest(`/api/websites/${websiteId}/runs/${runId}/ai-suggestions`, {
    method: 'POST',
  });
}
