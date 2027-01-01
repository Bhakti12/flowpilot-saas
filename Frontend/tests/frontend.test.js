import test from 'node:test';
import assert from 'node:assert/strict';

import {
  validatePasswordStrength,
  getPasswordChecklist,
} from '../src/features/auth/utils/passwordValidation.js';
import { configureApiClient, apiRequest } from '../src/services/apiClient.js';

test('passwordValidation enforces uppercase, lowercase, number, special char, and length', () => {
  assert.equal(validatePasswordStrength('Bhakti@1234'), '');
  assert.ok(validatePasswordStrength('Sh@1a'));
  assert.ok(validatePasswordStrength('bhakti@1234'));
  assert.ok(validatePasswordStrength('BHAKTI@1234'));
  assert.ok(validatePasswordStrength('Bhakti@abcd'));
  assert.ok(validatePasswordStrength('Bhakti1234'));

  const checklist = getPasswordChecklist('Bhakti@1234');
  assert.equal(checklist.every((item) => item.met), true);

  const partial = getPasswordChecklist('bhakti');
  assert.equal(partial.find((item) => item.label.includes('lowercase')).met, true);
  assert.equal(partial.find((item) => item.label.includes('uppercase')).met, false);
});

test('apiClient attaches Bearer token, retries once after 401 refresh, and handles network errors', async (t) => {
  let activeToken = 'expired-token';
  let refreshCalled = 0;
  let authFailed = false;

  configureApiClient({
    tokenGetter: () => activeToken,
    onRefreshSuccess: (data) => {
      activeToken = data.accessToken;
    },
    onAuthFailure: () => {
      authFailed = true;
    },
  });

  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url).endsWith('/api/auth/refresh')) {
      refreshCalled += 1;
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            success: true,
            data: { accessToken: 'fresh-token', user: { id: 'u1' } },
          };
        },
      };
    }

    if (options.headers.Authorization === 'Bearer expired-token') {
      return {
        ok: false,
        status: 401,
        async json() {
          return { success: false, message: 'Access token expired' };
        },
      };
    }

    return {
      ok: true,
      status: 200,
      async json() {
        return { success: true, data: { ok: true, usedToken: options.headers.Authorization } };
      },
    };
  });

  const res = await apiRequest('/api/websites');
  assert.equal(refreshCalled, 1);
  assert.equal(authFailed, false);
  assert.equal(res.data.usedToken, 'Bearer fresh-token');

  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('Failed to fetch');
  });

  await assert.rejects(() => apiRequest('/api/websites', { skipAuth: true }), {
    statusCode: 0,
    message: 'Unable to reach the server. Check your network connection.',
  });
});
