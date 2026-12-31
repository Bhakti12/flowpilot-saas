const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');

const userRepository = require('../repositories/user.repository');
const authTokenRepository = require('../repositories/auth_token.repository');
const emailService = require('../services/email.service');
const authService = require('../services/auth.service');
const adminService = require('../services/admin.service');
const tokenService = require('../services/token.service');
const { authenticate, requireRole } = require('../middlewares/auth.middleware');
const { getPasswordValidationError } = require('../validations/auth.validation');

test('authService.signup hashes password with bcrypt and creates user role by default', async (t) => {
  let savedUserPayload = null;
  let savedRefreshPayload = null;

  t.mock.method(userRepository, 'findByEmail', async () => null);
  t.mock.method(userRepository, 'createUser', async (payload) => {
    savedUserPayload = payload;
    return {
      _id: '65f000000000000000000001',
      name: payload.name,
      email: payload.email,
      role: payload.role,
      isDisabled: false,
      currentPlan: 'free',
      createdAt: new Date(),
    };
  });
  t.mock.method(authTokenRepository, 'createRefreshToken', async (payload) => {
    savedRefreshPayload = payload;
    return payload;
  });

  const result = await authService.signup({
    name: 'Alice',
    email: 'alice@example.com',
    password: 'Password123!',
  });

  assert.notEqual(savedUserPayload.passwordHash, 'Password123!');
  assert.equal(await bcrypt.compare('Password123!', savedUserPayload.passwordHash), true);
  assert.equal(savedUserPayload.role, 'user');
  assert.equal(result.user.email, 'alice@example.com');
  assert.ok(result.accessToken);
  assert.ok(result.refreshToken);
  assert.equal(savedRefreshPayload.tokenHash, tokenService.hashToken(result.refreshToken));
});

test('authService.refreshSession rotates refresh token and revokes family on reuse', async (t) => {
  const familyId = 'family-123';
  const storedUser = {
    _id: '65f000000000000000000002',
    name: 'Bob',
    email: 'bob@example.com',
    role: 'user',
    isDisabled: false,
    currentPlan: 'pro',
    createdAt: new Date(),
  };

  let createdNewToken = null;
  let rotatedCall = null;
  let revokedFamily = null;

  t.mock.method(authTokenRepository, 'findRefreshTokenByHash', async (hash) => {
    if (hash === tokenService.hashToken('valid-refresh')) {
      return {
        _id: 'tok-1',
        userId: storedUser._id,
        familyId,
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60000),
      };
    }
    if (hash === tokenService.hashToken('reused-refresh')) {
      return {
        _id: 'tok-0',
        userId: storedUser._id,
        familyId,
        revokedAt: new Date(),
        expiresAt: new Date(Date.now() + 60000),
      };
    }
    return null;
  });
  t.mock.method(userRepository, 'findById', async () => storedUser);
  t.mock.method(authTokenRepository, 'rotateRefreshToken', async (id, nextHash) => {
    rotatedCall = { id, nextHash };
    return { _id: id };
  });
  t.mock.method(authTokenRepository, 'createRefreshToken', async (payload) => {
    createdNewToken = payload;
    return payload;
  });
  t.mock.method(authTokenRepository, 'revokeRefreshTokenFamily', async (id) => {
    revokedFamily = id;
  });

  const refreshed = await authService.refreshSession('valid-refresh');
  assert.ok(refreshed.accessToken);
  assert.notEqual(refreshed.refreshToken, 'valid-refresh');
  assert.equal(rotatedCall.id, 'tok-1');
  assert.equal(createdNewToken.familyId, familyId);

  await assert.rejects(() => authService.refreshSession('reused-refresh'), {
    statusCode: 401,
  });
  assert.equal(revokedFamily, familyId);
});

test('getPasswordValidationError enforces standard strong password rules', () => {
  assert.equal(getPasswordValidationError('Bhakti@1234'), null);
  assert.ok(getPasswordValidationError('bhakti@1234'));
  assert.ok(getPasswordValidationError('BHAKTI@1234'));
  assert.ok(getPasswordValidationError('Bhakti@abcd'));
  assert.ok(getPasswordValidationError('Bhakti1234'));
  assert.ok(getPasswordValidationError('Bh@1'));
});

test('authService.forgotPassword and resetPassword enforce single-use token, password reuse check, and revoke sessions', async (t) => {
  const userId = '65f000000000000000000003';
  const currentPasswordHash = await bcrypt.hash('Bhakti@1234', 4);
  let capturedEmail = null;
  let storedHash = null;
  let updatedPasswordHash = null;
  let revokedAllUserId = null;

  t.mock.method(userRepository, 'findByEmail', async () => ({
    _id: userId,
    name: 'Carol',
    email: 'carol@example.com',
    isDisabled: false,
  }));
  t.mock.method(authTokenRepository, 'invalidatePendingResetTokens', async () => {});
  t.mock.method(authTokenRepository, 'createPasswordResetToken', async (payload) => {
    storedHash = payload.tokenHash;
    return payload;
  });
  t.mock.method(emailService, 'sendPasswordResetEmail', async (payload) => {
    capturedEmail = payload;
    return { delivered: true };
  });

  await authService.forgotPassword({ email: 'carol@example.com' });
  assert.ok(capturedEmail);
  assert.equal(capturedEmail.to, 'carol@example.com');
  assert.equal(tokenService.hashToken(capturedEmail.token), storedHash);

  let consumed = false;
  t.mock.method(authTokenRepository, 'findActiveResetToken', async (hash) => {
    if (hash === storedHash && !consumed) {
      return { userId };
    }
    return null;
  });
  t.mock.method(authTokenRepository, 'consumePasswordResetToken', async (hash) => {
    if (hash === storedHash && !consumed) {
      consumed = true;
      return { userId };
    }
    return null;
  });
  t.mock.method(userRepository, 'findById', async () => ({
    _id: userId,
    isDisabled: false,
    passwordHash: currentPasswordHash,
    passwordHistory: [currentPasswordHash],
  }));
  t.mock.method(userRepository, 'updatePasswordById', async (_id, hash) => {
    updatedPasswordHash = hash;
  });
  t.mock.method(authTokenRepository, 'revokeAllUserRefreshTokens', async (id) => {
    revokedAllUserId = id;
  });

  await assert.rejects(
    () =>
      authService.resetPassword({
        token: capturedEmail.token,
        newPassword: 'Bhakti@1234',
      }),
    {
      statusCode: 400,
      message: 'This password was already used by your account. Please choose a new password.',
    }
  );

  await authService.resetPassword({
    token: capturedEmail.token,
    newPassword: 'NewSecurePassword99!',
  });

  assert.equal(await bcrypt.compare('NewSecurePassword99!', updatedPasswordHash), true);
  assert.equal(revokedAllUserId, userId);

  await assert.rejects(
    () =>
      authService.resetPassword({
        token: capturedEmail.token,
        newPassword: 'AnotherPassword99!',
      }),
    { statusCode: 400 }
  );
});

test('authenticate rejects revoked session and requireRole enforces admin role', async (t) => {
  const userId = '65f000000000000000000004';
  const jwtToken = tokenService.signAccessToken({
    userId,
    role: 'user',
    sessionId: 'sess-1',
  });

  t.mock.method(userRepository, 'findById', async () => ({
    _id: userId,
    name: 'Dave',
    email: 'dave@example.com',
    role: 'user',
    isDisabled: false,
    currentPlan: 'free',
    createdAt: new Date(),
  }));

  let sessionActive = false;
  t.mock.method(authTokenRepository, 'hasActiveSession', async () => sessionActive);

  let forwardedError = null;
  await authenticate(
    { headers: { authorization: `Bearer ${jwtToken}` } },
    {},
    (err) => {
      forwardedError = err;
    }
  );
  assert.equal(forwardedError.statusCode, 401);

  sessionActive = true;
  const req = { headers: { authorization: `Bearer ${jwtToken}` } };
  let authNextErr = null;
  await authenticate(req, {}, (err) => {
    authNextErr = err || null;
  });
  assert.equal(authNextErr, null);
  assert.equal(req.user.role, 'user');

  let roleErr = null;
  requireRole('admin')(req, {}, (err) => {
    roleErr = err;
  });
  assert.equal(roleErr.statusCode, 403);
});

test('adminService.updateUserStatus prevents self-disable and revokes sessions when disabling user', async (t) => {
  await assert.rejects(
    () =>
      adminService.updateUserStatus({
        adminUserId: 'admin-1',
        targetUserId: 'admin-1',
        isDisabled: true,
      }),
    { statusCode: 400 }
  );

  let revokedUserId = null;
  t.mock.method(userRepository, 'findById', async () => ({
    _id: 'user-2',
    name: 'Eve',
    email: 'eve@example.com',
    role: 'user',
    isDisabled: false,
  }));
  t.mock.method(userRepository, 'updateStatusById', async (_id, isDisabled) => ({
    _id: 'user-2',
    name: 'Eve',
    email: 'eve@example.com',
    role: 'user',
    isDisabled,
    currentPlan: 'free',
    createdAt: new Date(),
  }));
  t.mock.method(authTokenRepository, 'revokeAllUserRefreshTokens', async (id) => {
    revokedUserId = id;
  });

  const updated = await adminService.updateUserStatus({
    adminUserId: 'admin-1',
    targetUserId: 'user-2',
    isDisabled: true,
  });

  assert.equal(updated.isDisabled, true);
  assert.equal(revokedUserId, 'user-2');
});
