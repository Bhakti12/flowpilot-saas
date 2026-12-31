import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { configureApiClient } from '../../../services/apiClient';
import * as authService from '../../../services/auth.service';
import { AuthContext } from './useAuth';

const SESSION_HINT_KEY = 'flowpilot_has_session';

function readSessionHint() {
  try {
    return window.localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSessionHint(enabled) {
  try {
    if (enabled) {
      window.localStorage.setItem(SESSION_HINT_KEY, '1');
    } else {
      window.localStorage.removeItem(SESSION_HINT_KEY);
    }
  } catch {
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [accessToken, setAccessToken] = useState(null);
  const [isInitializing, setIsInitializing] = useState(() => readSessionHint());
  const accessTokenRef = useRef(null);

  const applySession = useCallback((sessionData) => {
    const nextToken = sessionData?.accessToken || null;
    const nextUser = sessionData?.user || null;
    accessTokenRef.current = nextToken;
    setAccessToken(nextToken);
    setUser(nextUser);
    writeSessionHint(Boolean(nextToken && nextUser));
  }, []);

  const clearSession = useCallback(() => {
    accessTokenRef.current = null;
    setAccessToken(null);
    setUser(null);
    writeSessionHint(false);
  }, []);

  useEffect(() => {
    configureApiClient({
      tokenGetter: () => accessTokenRef.current,
      onRefreshSuccess: applySession,
      onAuthFailure: clearSession,
    });
  }, [applySession, clearSession]);

  useEffect(() => {
    if (!readSessionHint()) {
      return undefined;
    }

    let active = true;

    async function restoreSession() {
      try {
        const sessionData = await authService.refreshSession();
        if (active) {
          applySession(sessionData);
        }
      } catch {
        if (active) {
          clearSession();
        }
      } finally {
        if (active) {
          setIsInitializing(false);
        }
      }
    }

    restoreSession();

    return () => {
      active = false;
    };
  }, [applySession, clearSession]);

  const login = useCallback(
    async (credentials) => {
      const response = await authService.login(credentials);
      applySession(response.data);
      return response.data.user;
    },
    [applySession]
  );

  const signup = useCallback(
    async (payload) => {
      const response = await authService.signup(payload);
      applySession(response.data);
      return response.data.user;
    },
    [applySession]
  );

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } catch {
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const logoutAll = useCallback(async () => {
    try {
      await authService.logoutAll();
    } catch {
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const refreshUser = useCallback(async () => {
    try {
      const response = await authService.getMe();
      setUser(response.data.user);
      return response.data.user;
    } catch (error) {
      if (error?.statusCode === 401 || error?.statusCode === 403) {
        clearSession();
      }
      throw error;
    }
  }, [clearSession]);

  const value = useMemo(
    () => ({
      user,
      accessToken,
      isInitializing,
      isAuthenticated: Boolean(user && accessToken),
      login,
      signup,
      logout,
      logoutAll,
      refreshUser,
    }),
    [user, accessToken, isInitializing, login, signup, logout, logoutAll, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
