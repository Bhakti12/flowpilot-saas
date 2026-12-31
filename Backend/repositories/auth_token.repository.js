const { RefreshToken, PasswordResetToken } = require('../models');

async function createRefreshToken({ userId, tokenHash, familyId, expiresAt }) {
  try {
    return await RefreshToken.create({
      userId,
      tokenHash,
      familyId,
      expiresAt,
    });
  } catch (error) {
    console.error('authTokenRepository.createRefreshToken failed:', error.message);
    throw error;
  }
}

async function findRefreshTokenByHash(tokenHash) {
  try {
    return await RefreshToken.findOne({ tokenHash });
  } catch (error) {
    console.error('authTokenRepository.findRefreshTokenByHash failed:', error.message);
    throw error;
  }
}

async function rotateRefreshToken(tokenId, replacedByTokenHash) {
  try {
    return await RefreshToken.findOneAndUpdate(
      { _id: tokenId, revokedAt: null },
      {
        $set: {
          revokedAt: new Date(),
          replacedByTokenHash,
        },
      },
      { returnDocument: 'after' }
    );
  } catch (error) {
    console.error('authTokenRepository.rotateRefreshToken failed:', error.message);
    throw error;
  }
}

async function revokeRefreshTokenByHash(tokenHash) {
  try {
    return await RefreshToken.findOneAndUpdate(
      { tokenHash, revokedAt: null },
      { $set: { revokedAt: new Date() } },
      { returnDocument: 'after' }
    );
  } catch (error) {
    console.error('authTokenRepository.revokeRefreshTokenByHash failed:', error.message);
    throw error;
  }
}

async function revokeRefreshTokenFamily(familyId) {
  try {
    return await RefreshToken.updateMany(
      { familyId, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
  } catch (error) {
    console.error('authTokenRepository.revokeRefreshTokenFamily failed:', error.message);
    throw error;
  }
}

async function revokeAllUserRefreshTokens(userId) {
  try {
    return await RefreshToken.updateMany(
      { userId, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
  } catch (error) {
    console.error('authTokenRepository.revokeAllUserRefreshTokens failed:', error.message);
    throw error;
  }
}

async function hasActiveSession(userId, familyId) {
  try {
    const existing = await RefreshToken.exists({
      userId,
      familyId,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    });
    return Boolean(existing);
  } catch (error) {
    console.error('authTokenRepository.hasActiveSession failed:', error.message);
    throw error;
  }
}

async function invalidatePendingResetTokens(userId) {
  try {
    return await PasswordResetToken.updateMany(
      { userId, usedAt: null },
      { $set: { usedAt: new Date() } }
    );
  } catch (error) {
    console.error('authTokenRepository.invalidatePendingResetTokens failed:', error.message);
    throw error;
  }
}

async function createPasswordResetToken({ userId, tokenHash, expiresAt }) {
  try {
    return await PasswordResetToken.create({
      userId,
      tokenHash,
      expiresAt,
    });
  } catch (error) {
    console.error('authTokenRepository.createPasswordResetToken failed:', error.message);
    throw error;
  }
}

async function findActiveResetToken(tokenHash) {
  try {
    return await PasswordResetToken.findOne({
      tokenHash,
      usedAt: null,
      expiresAt: { $gt: new Date() },
    });
  } catch (error) {
    console.error('authTokenRepository.findActiveResetToken failed:', error.message);
    throw error;
  }
}

async function consumePasswordResetToken(tokenHash) {
  try {
    return await PasswordResetToken.findOneAndUpdate(
      {
        tokenHash,
        usedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $set: { usedAt: new Date() } },
      { returnDocument: 'after' }
    );
  } catch (error) {
    console.error('authTokenRepository.consumePasswordResetToken failed:', error.message);
    throw error;
  }
}

module.exports = {
  createRefreshToken,
  findRefreshTokenByHash,
  rotateRefreshToken,
  revokeRefreshTokenByHash,
  revokeRefreshTokenFamily,
  revokeAllUserRefreshTokens,
  hasActiveSession,
  invalidatePendingResetTokens,
  createPasswordResetToken,
  findActiveResetToken,
  consumePasswordResetToken,
};
