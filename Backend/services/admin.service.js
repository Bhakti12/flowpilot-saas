const { AppError } = require('../configs/error_handler');
const userRepository = require('../repositories/user.repository');
const authTokenRepository = require('../repositories/auth_token.repository');
const { sanitizeUser } = require('./auth.service');

async function listUsers({ search, role, isDisabled, page = 1, limit = 20 }) {
  try {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));

    let parsedDisabled;
    if (isDisabled === 'true' || isDisabled === true) {
      parsedDisabled = true;
    } else if (isDisabled === 'false' || isDisabled === false) {
      parsedDisabled = false;
    }

    const result = await userRepository.listUsers({
      search: typeof search === 'string' ? search.trim() : '',
      role: ['user', 'admin'].includes(role) ? role : undefined,
      isDisabled: parsedDisabled,
      page: safePage,
      limit: safeLimit,
    });

    return {
      users: result.users.map(sanitizeUser),
      pagination: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: Math.max(1, Math.ceil(result.total / result.limit)),
      },
    };
  } catch (error) {
    console.error('adminService.listUsers failed:', error.message);
    throw error;
  }
}

async function updateUserStatus({ adminUserId, targetUserId, isDisabled }) {
  try {
    if (String(adminUserId) === String(targetUserId)) {
      throw new AppError('Administrators cannot disable or modify their own active status', 400);
    }

    const targetUser = await userRepository.findById(targetUserId);
    if (!targetUser) {
      throw new AppError('User not found', 404);
    }

    const updatedUser = await userRepository.updateStatusById(targetUserId, isDisabled);

    if (isDisabled) {
      await authTokenRepository.revokeAllUserRefreshTokens(targetUserId);
    }

    return sanitizeUser(updatedUser);
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('adminService.updateUserStatus failed:', error.message);
    }
    throw error;
  }
}

module.exports = {
  listUsers,
  updateUserStatus,
};
