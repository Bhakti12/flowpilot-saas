const API_BASE_URL = (import.meta.env?.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');
const DEFAULT_TIMEOUT_MS = 15000;

let getAccessToken = () => null;
let onTokensRefreshed = () => {};
let onUnauthorized = () => {};
let refreshPromise = null;

export function configureApiClient({ tokenGetter, onRefreshSuccess, onAuthFailure }) {
  if (tokenGetter) getAccessToken = tokenGetter;
  if (onRefreshSuccess) onTokensRefreshed = onRefreshSuccess;
  if (onAuthFailure) onUnauthorized = onAuthFailure;
}

async function parseJsonSafe(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function executeFetch(url, fetchOptions = {}, externalSignal) {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, DEFAULT_TIMEOUT_MS);

  try {
    return await fetch(url, {
      ...fetchOptions,
      signal: controller.signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') {
      if (timedOut) {
        const timeoutErr = new Error('Request timed out. Please try again.');
        timeoutErr.statusCode = 408;
        throw timeoutErr;
      }
      throw error;
    }

    const networkErr = new Error('Unable to reach the server. Check your network connection.');
    networkErr.statusCode = 0;
    throw networkErr;
  } finally {
    clearTimeout(timerId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function refreshAccessToken() {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    const response = await executeFetch(`${API_BASE_URL}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
    });

    const payload = await parseJsonSafe(response);

    if (!response.ok || !payload?.success) {
      const err = new Error(payload?.message || 'Session expired');
      err.statusCode = response.status;
      throw err;
    }

    onTokensRefreshed(payload.data);
    return payload.data;
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

export async function apiRequest(path, options = {}) {
  const {
    method = 'GET',
    body,
    headers = {},
    skipAuth = false,
    retryOnUnauthorized = true,
    signal,
  } = options;

  const requestHeaders = { ...headers };
  if (body !== undefined && !(body instanceof FormData)) {
    requestHeaders['Content-Type'] = 'application/json';
  }

  const token = !skipAuth ? getAccessToken() : null;
  if (token) {
    requestHeaders.Authorization = `Bearer ${token}`;
  }

  const requestInit = {
    method,
    credentials: 'include',
    headers: requestHeaders,
    body: body !== undefined && !(body instanceof FormData) ? JSON.stringify(body) : body,
  };

  const response = await executeFetch(`${API_BASE_URL}${path}`, requestInit, signal);

  if (response.status === 401 && !skipAuth && retryOnUnauthorized) {
    try {
      const refreshed = await refreshAccessToken();
      const retryHeaders = {
        ...requestHeaders,
        Authorization: `Bearer ${refreshed.accessToken}`,
      };
      const retryResponse = await executeFetch(
        `${API_BASE_URL}${path}`,
        {
          ...requestInit,
          headers: retryHeaders,
        },
        signal
      );
      const retryPayload = await parseJsonSafe(retryResponse);
      if (!retryResponse.ok || !retryPayload?.success) {
        const err = new Error(retryPayload?.message || 'Request failed');
        err.statusCode = retryResponse.status;
        err.errors = retryPayload?.errors;
        throw err;
      }
      return retryPayload;
    } catch (refreshError) {
      if (refreshError?.name !== 'AbortError') {
        onUnauthorized();
      }
      throw refreshError;
    }
  }

  const payload = await parseJsonSafe(response);

  if (!response.ok || !payload?.success) {
    const err = new Error(payload?.message || 'Request failed');
    err.statusCode = response.status;
    err.errors = payload?.errors;
    throw err;
  }

  return payload;
}
