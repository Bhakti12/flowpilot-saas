import { apiRequest, refreshAccessToken } from './apiClient';

export function signup(data) {
  return apiRequest('/api/auth/signup', {
    method: 'POST',
    body: data,
    skipAuth: true,
  });
}

export function login(data) {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    body: data,
    skipAuth: true,
  });
}

export function logout() {
  return apiRequest('/api/auth/logout', {
    method: 'POST',
    retryOnUnauthorized: false,
  });
}

export function logoutAll() {
  return apiRequest('/api/auth/logout-all', {
    method: 'POST',
  });
}

export function refreshSession() {
  return refreshAccessToken();
}

export function getMe() {
  return apiRequest('/api/auth/me', {
    method: 'GET',
  });
}

export function forgotPassword(data) {
  return apiRequest('/api/auth/forgot-password', {
    method: 'POST',
    body: data,
    skipAuth: true,
  });
}

export function resetPassword(data) {
  return apiRequest('/api/auth/reset-password', {
    method: 'POST',
    body: data,
    skipAuth: true,
  });
}
