const { sendSuccess } = require('../configs/response');
const adminService = require('../services/admin.service');

async function listUsers(req, res, next) {
  try {
    const { search, role, isDisabled, page, limit } = req.query;
    const result = await adminService.listUsers({
      search,
      role,
      isDisabled,
      page,
      limit,
    });

    return sendSuccess(res, {
      message: 'Users fetched successfully',
      data: result.users,
      meta: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

async function updateUserStatus(req, res, next) {
  try {
    const user = await adminService.updateUserStatus({
      adminUserId: req.user.id,
      targetUserId: req.params.userId,
      isDisabled: req.body.isDisabled,
    });

    return sendSuccess(res, {
      message: `User account ${user.isDisabled ? 'disabled' : 'enabled'} successfully`,
      data: { user },
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  listUsers,
  updateUserStatus,
};
