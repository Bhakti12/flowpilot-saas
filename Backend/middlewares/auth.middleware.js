const { AppError } = require('../configs/error_handler');
const tokenService = require('../services/token.service');
const userRepository = require('../repositories/user.repository');
const authTokenRepository = require('../repositories/auth_token.repository');
const { sanitizeUser } = require('../services/auth.service');

async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (!bearerToken) {
      return next(new AppError('Authentication required', 401));
    }

    let payload;
    try {
      payload = tokenService.verifyAccessToken(bearerToken);
    } catch (error) {
      const message =
        error.name === 'TokenExpiredError' ? 'Access token expired' : 'Invalid access token';
      return next(new AppError(message, 401));
    }

    if (!payload?.sub || !payload?.sessionId) {
      return next(new AppError('Invalid token payload', 401));
    }

    const user = await userRepository.findById(payload.sub);
    if (!user) {
      return next(new AppError('User account not found', 401));
    }

    if (user.isDisabled) {
      return next(new AppError('Your account has been disabled by an administrator', 403));
    }

    const sessionActive = await authTokenRepository.hasActiveSession(user._id, payload.sessionId);
    if (!sessionActive) {
      return next(new AppError('Session has expired or been revoked', 401));
    }

    req.user = {
      ...sanitizeUser(user),
      sessionId: payload.sessionId,
    };

    return next();
  } catch (error) {
    return next(error);
  }
}

function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    try {
      if (!req.user) {
        return next(new AppError('Authentication required', 401));
      }

      if (!allowedRoles.includes(req.user.role)) {
        return next(new AppError('Forbidden: insufficient permissions', 403));
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = {
  authenticate,
  requireRole,
};
