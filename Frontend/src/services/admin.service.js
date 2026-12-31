import { apiRequest } from './apiClient';

export function listUsers(params = {}, requestOptions = {}) {
  const searchParams = new URLSearchParams();
  if (params.search) searchParams.set('search', params.search);
  if (params.role) searchParams.set('role', params.role);
  if (params.isDisabled !== undefined && params.isDisabled !== '') {
    searchParams.set('isDisabled', String(params.isDisabled));
  }
  if (params.page) searchParams.set('page', String(params.page));
  if (params.limit) searchParams.set('limit', String(params.limit));

  const queryString = searchParams.toString();
  const path = queryString ? `/api/admin/users?${queryString}` : '/api/admin/users';

  return apiRequest(path, {
    method: 'GET',
    signal: requestOptions.signal,
  });
}

export function updateUserStatus(userId, isDisabled) {
  return apiRequest(`/api/admin/users/${userId}/status`, {
    method: 'PATCH',
    body: { isDisabled },
  });
}
