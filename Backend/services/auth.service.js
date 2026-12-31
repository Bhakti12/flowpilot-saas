const bcrypt = require('bcrypt');
const envConfig = require('../configs/env_config');
const { AppError } = require('../configs/error_handler');
const userRepository = require('../repositories/user.repository');
const authTokenRepository = require('../repositories/auth_token.repository');
const tokenService = require('./token.service');
const emailService = require('./email.service');

function sanitizeUser(user) {
  try {
    return {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      isDisabled: user.isDisabled,
      currentPlan: user.currentPlan,
      createdAt: user.createdAt,
    };
  } catch (error) {
    console.error('authService.sanitizeUser failed:', error.message);
    throw error;
  }
}

function getRefreshTokenExpiry() {
  try {
    return new Date(Date.now() + envConfig.refreshTokenExpiresDays * 24 * 60 * 60 * 1000);
  } catch (error) {
    console.error('authService.getRefreshTokenExpiry failed:', error.message);
    throw error;
  }
}

async function issueSessionTokens(user, familyId = tokenService.generateSessionId()) {
  try {
    const refreshToken = tokenService.generateOpaqueToken();
    const tokenHash = tokenService.hashToken(refreshToken);

    await authTokenRepository.createRefreshToken({
      userId: user._id,
      tokenHash,
      familyId,
      expiresAt: getRefreshTokenExpiry(),
    });

    const accessToken = tokenService.signAccessToken({
      userId: user._id,
      role: user.role,
      sessionId: familyId,
    });

    return { accessToken, refreshToken, sessionId: familyId };
  } catch (error) {
    console.error('authService.issueSessionTokens failed:', error.message);
    throw error;
  }
}

async function signup({ name, email, password }) {
  try {
    const existingUser = await userRepository.findByEmail(email);
    if (existingUser) {
      throw new AppError('An account with this email already exists', 409);
    }

    const passwordHash = await bcrypt.hash(password, envConfig.bcryptSaltRounds);
    const user = await userRepository.createUser({
      name,
      email,
      passwordHash,
      role: 'user',
    });

    const tokens = await issueSessionTokens(user);
    return {
      user: sanitizeUser(user),
      ...tokens,
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('authService.signup failed:', error.message);
    }
    throw error;
  }
}

async function login({ email, password }) {
  try {
    const user = await userRepository.findByEmail(email, { includePassword: true });
    if (!user) {
      throw new AppError('Invalid email or password', 401);
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      throw new AppError('Invalid email or password', 401);
    }

    if (user.isDisabled) {
      throw new AppError('Your account has been disabled by an administrator', 403);
    }

    const tokens = await issueSessionTokens(user);
    return {
      user: sanitizeUser(user),
      ...tokens,
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('authService.login failed:', error.message);
    }
    throw error;
  }
}

async function refreshSession(rawRefreshToken) {
  try {
    if (!rawRefreshToken) {
      throw new AppError('Refresh token is required', 401);
    }

    const tokenHash = tokenService.hashToken(rawRefreshToken);
    const existingToken = await authTokenRepository.findRefreshTokenByHash(tokenHash);

    if (!existingToken) {
      throw new AppError('Invalid refresh token', 401);
    }

    if (existingToken.revokedAt !== null) {
      await authTokenRepository.revokeRefreshTokenFamily(existingToken.familyId);
      throw new AppError('Refresh token reuse detected. Please log in again.', 401);
    }

    if (existingToken.expiresAt <= new Date()) {
      throw new AppError('Refresh token has expired', 401);
    }

    const user = await userRepository.findById(existingToken.userId);
    if (!user) {
      throw new AppError('User account no longer exists', 401);
    }

    if (user.isDisabled) {
      await authTokenRepository.revokeAllUserRefreshTokens(user._id);
      throw new AppError('Your account has been disabled by an administrator', 403);
    }

    const nextRefreshToken = tokenService.generateOpaqueToken();
    const nextTokenHash = tokenService.hashToken(nextRefreshToken);

    const rotated = await authTokenRepository.rotateRefreshToken(existingToken._id, nextTokenHash);
    if (!rotated) {
      await authTokenRepository.revokeRefreshTokenFamily(existingToken.familyId);
      throw new AppError('Refresh token reuse detected. Please log in again.', 401);
    }

    await authTokenRepository.createRefreshToken({
      userId: user._id,
      tokenHash: nextTokenHash,
      familyId: existingToken.familyId,
      expiresAt: getRefreshTokenExpiry(),
    });

    const accessToken = tokenService.signAccessToken({
      userId: user._id,
      role: user.role,
      sessionId: existingToken.familyId,
    });

    return {
      user: sanitizeUser(user),
      accessToken,
      refreshToken: nextRefreshToken,
      sessionId: existingToken.familyId,
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('authService.refreshSession failed:', error.message);
    }
    throw error;
  }
}

async function logout({ refreshToken, sessionId }) {
  try {
    if (refreshToken) {
      const tokenHash = tokenService.hashToken(refreshToken);
      const tokenRecord = await authTokenRepository.findRefreshTokenByHash(tokenHash);
      if (tokenRecord) {
        await authTokenRepository.revokeRefreshTokenFamily(tokenRecord.familyId);
      }
    }

    if (sessionId) {
      await authTokenRepository.revokeRefreshTokenFamily(sessionId);
    }
  } catch (error) {
    console.error('authService.logout failed:', error.message);
    throw error;
  }
}

async function logoutAll(userId) {
  try {
    await authTokenRepository.revokeAllUserRefreshTokens(userId);
  } catch (error) {
    console.error('authService.logoutAll failed:', error.message);
    throw error;
  }
}

async function forgotPassword({ email }) {
  try {
    const user = await userRepository.findByEmail(email);

    if (user && !user.isDisabled) {
      await authTokenRepository.invalidatePendingResetTokens(user._id);

      const rawToken = tokenService.generateOpaqueToken();
      const tokenHash = tokenService.hashToken(rawToken);
      const expiresAt = new Date(Date.now() + envConfig.resetTokenExpiresMinutes * 60 * 1000);

      await authTokenRepository.createPasswordResetToken({
        userId: user._id,
        tokenHash,
        expiresAt,
      });

      const resetUrl = `${envConfig.clientUrl}/reset-password?token=${rawToken}`;
      try {
        await emailService.sendPasswordResetEmail({
          to: user.email,
          name: user.name,
          resetUrl,
          token: rawToken,
          expiresMinutes: envConfig.resetTokenExpiresMinutes,
        });
      } catch (emailError) {
        if (emailError instanceof AppError) {
          throw emailError;
        }
        console.error('Failed to dispatch password reset email:', emailError.message);
        throw new AppError('Unable to send password reset email right now', 503);
      }
    }

    return {
      message: 'If an account with that email exists, a password reset link has been sent.',
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('authService.forgotPassword failed:', error.message);
    }
    throw error;
  }
}

async function resetPassword({ token, newPassword }) {
  try {
    const tokenHash = tokenService.hashToken(token);
    const activeToken = await authTokenRepository.findActiveResetToken(tokenHash);

    if (!activeToken) {
      throw new AppError('Password reset token is invalid or has expired', 400);
    }

    const user = await userRepository.findById(activeToken.userId, {
      includePassword: true,
      includePasswordHistory: true,
    });
    if (!user) {
      throw new AppError('Account not found', 404);
    }

    if (user.isDisabled) {
      throw new AppError('Your account has been disabled by an administrator', 403);
    }

    const hashesToCheck = Array.from(
      new Set([user.passwordHash, ...(user.passwordHistory || [])].filter(Boolean))
    );

    for (const previousHash of hashesToCheck) {
      const reused = await bcrypt.compare(newPassword, previousHash);
      if (reused) {
        throw new AppError(
          'This password was already used by your account. Please choose a new password.',
          400
        );
      }
    }

    const consumedToken = await authTokenRepository.consumePasswordResetToken(tokenHash);
    if (!consumedToken) {
      throw new AppError('Password reset token is invalid or has expired', 400);
    }

    const passwordHash = await bcrypt.hash(newPassword, envConfig.bcryptSaltRounds);
    await userRepository.updatePasswordById(user._id, passwordHash);
    await authTokenRepository.revokeAllUserRefreshTokens(user._id);

    return {
      message: 'Password has been reset successfully. Please log in with your new password.',
    };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('authService.resetPassword failed:', error.message);
    }
    throw error;
  }
}

async function getCurrentUser(userId) {
  try {
    const user = await userRepository.findById(userId);
    if (!user) {
      throw new AppError('User not found', 404);
    }
    return sanitizeUser(user);
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('authService.getCurrentUser failed:', error.message);
    }
    throw error;
  }
}

module.exports = {
  sanitizeUser,
  signup,
  login,
  refreshSession,
  logout,
  logoutAll,
  forgotPassword,
  resetPassword,
  getCurrentUser,
};
