const envConfig = require('../configs/env_config');
const { sendSuccess } = require('../configs/response');
const authService = require('../services/auth.service');

const REFRESH_COOKIE_NAME = 'flowpilot_refresh';

function getRefreshCookieOptions() {
  return {
    httpOnly: true,
    secure: envConfig.cookieSecure,
    sameSite: envConfig.cookieSecure ? 'none' : 'lax',
    maxAge: envConfig.refreshTokenExpiresDays * 24 * 60 * 60 * 1000,
    path: '/api/auth',
  };
}

function getClearCookieOptions() {
  return {
    httpOnly: true,
    secure: envConfig.cookieSecure,
    sameSite: envConfig.cookieSecure ? 'none' : 'lax',
    path: '/api/auth',
  };
}

async function signup(req, res, next) {
  try {
    const { user, accessToken, refreshToken } = await authService.signup(req.body);
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, getRefreshCookieOptions());

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Account created successfully',
      data: { user, accessToken },
    });
  } catch (error) {
    return next(error);
  }
}

async function login(req, res, next) {
  try {
    const { user, accessToken, refreshToken } = await authService.login(req.body);
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, getRefreshCookieOptions());

    return sendSuccess(res, {
      message: 'Logged in successfully',
      data: { user, accessToken },
    });
  } catch (error) {
    return next(error);
  }
}

async function refresh(req, res, next) {
  try {
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME] || req.body?.refreshToken;
    const { user, accessToken, refreshToken } = await authService.refreshSession(rawRefreshToken);
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, getRefreshCookieOptions());

    return sendSuccess(res, {
      message: 'Session refreshed successfully',
      data: { user, accessToken },
    });
  } catch (error) {
    return next(error);
  }
}

async function logout(req, res, next) {
  try {
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME] || req.body?.refreshToken;
    await authService.logout({
      refreshToken: rawRefreshToken,
      sessionId: req.user?.sessionId,
    });

    res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());

    return sendSuccess(res, {
      message: 'Logged out successfully',
    });
  } catch (error) {
    return next(error);
  }
}

async function logoutAll(req, res, next) {
  try {
    await authService.logoutAll(req.user.id);
    res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());

    return sendSuccess(res, {
      message: 'All active sessions revoked',
    });
  } catch (error) {
    return next(error);
  }
}

async function forgotPassword(req, res, next) {
  try {
    const result = await authService.forgotPassword(req.body);

    return sendSuccess(res, {
      message: result.message,
    });
  } catch (error) {
    return next(error);
  }
}

async function resetPassword(req, res, next) {
  try {
    const result = await authService.resetPassword(req.body);
    res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());

    return sendSuccess(res, {
      message: result.message,
    });
  } catch (error) {
    return next(error);
  }
}

async function me(req, res, next) {
  try {
    const user = await authService.getCurrentUser(req.user.id);

    return sendSuccess(res, {
      message: 'Authenticated user profile',
      data: { user },
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  signup,
  login,
  refresh,
  logout,
  logoutAll,
  forgotPassword,
  resetPassword,
  me,
};
