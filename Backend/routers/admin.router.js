const express = require('express');
const adminController = require('../controllers/admin.controller');
const { authenticate, requireRole } = require('../middlewares/auth.middleware');
const { validateUserStatus } = require('../validations/auth.validation');

const adminRouter = express.Router();

adminRouter.use(authenticate, requireRole('admin'));

adminRouter.get('/users', adminController.listUsers);
adminRouter.patch('/users/:userId/status', validateUserStatus, adminController.updateUserStatus);

module.exports = adminRouter;
