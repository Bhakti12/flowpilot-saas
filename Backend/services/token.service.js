const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const envConfig = require('../configs/env_config');

function hashToken(rawToken) {
  try {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  } catch (error) {
    console.error('tokenService.hashToken failed:', error.message);
    throw error;
  }
}

function generateOpaqueToken() {
  try {
    return crypto.randomBytes(40).toString('hex');
  } catch (error) {
    console.error('tokenService.generateOpaqueToken failed:', error.message);
    throw error;
  }
}

function generateSessionId() {
  try {
    return crypto.randomUUID();
  } catch (error) {
    console.error('tokenService.generateSessionId failed:', error.message);
    throw error;
  }
}

function signAccessToken({ userId, role, sessionId }) {
  try {
    return jwt.sign(
      {
        sub: String(userId),
        role,
        sessionId,
      },
      envConfig.jwtAccessSecret,
      { expiresIn: envConfig.jwtAccessExpiresIn }
    );
  } catch (error) {
    console.error('tokenService.signAccessToken failed:', error.message);
    throw error;
  }
}

function verifyAccessToken(token) {
  try {
    return jwt.verify(token, envConfig.jwtAccessSecret);
  } catch (error) {
    console.error('tokenService.verifyAccessToken failed:', error.message);
    throw error;
  }
}

module.exports = {
  hashToken,
  generateOpaqueToken,
  generateSessionId,
  signAccessToken,
  verifyAccessToken,
};
