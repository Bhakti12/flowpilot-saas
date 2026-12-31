const express = require('express');
const authController = require('../controllers/auth.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const {
  validateSignup,
  validateLogin,
  validateForgotPassword,
  validateResetPassword,
} = require('../validations/auth.validation');

const authRouter = express.Router();

authRouter.post('/signup', validateSignup, authController.signup);
authRouter.post('/login', validateLogin, authController.login);
authRouter.post('/refresh', authController.refresh);
authRouter.post('/logout', authController.logout);
authRouter.post('/logout-all', authenticate, authController.logoutAll);
authRouter.post('/forgot-password', validateForgotPassword, authController.forgotPassword);
authRouter.post('/reset-password', validateResetPassword, authController.resetPassword);
authRouter.get('/me', authenticate, authController.me);

module.exports = authRouter;
