const mongoose = require('mongoose');
const { AppError } = require('../configs/error_handler');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UPPERCASE_REGEX = /[A-Z]/;
const LOWERCASE_REGEX = /[a-z]/;
const NUMBER_REGEX = /[0-9]/;
const SPECIAL_CHAR_REGEX = /[^A-Za-z0-9]/;

function getPasswordValidationError(password) {
  try {
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return 'Password must be between 8 and 128 characters long';
    }
    if (!UPPERCASE_REGEX.test(password)) {
      return 'Password must include at least one uppercase letter';
    }
    if (!LOWERCASE_REGEX.test(password)) {
      return 'Password must include at least one lowercase letter';
    }
    if (!NUMBER_REGEX.test(password)) {
      return 'Password must include at least one number';
    }
    if (!SPECIAL_CHAR_REGEX.test(password)) {
      return 'Password must include at least one special character (e.g. @, #, $, !)';
    }
    return null;
  } catch (error) {
    console.error('getPasswordValidationError failed:', error.message);
    return 'Invalid password format';
  }
}

function validateSignup(req, _res, next) {
  try {
    const { name, email, password } = req.body || {};
    const errors = [];

    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 100) {
      errors.push({ field: 'name', message: 'Name must be between 2 and 100 characters' });
    }

    if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      errors.push({ field: 'email', message: 'A valid email address is required' });
    }

    const passwordError = getPasswordValidationError(password);
    if (passwordError) {
      errors.push({ field: 'password', message: passwordError });
    }

    if (errors.length > 0) {
      return next(new AppError(errors[0].message, 400, errors));
    }

    req.body.name = name.trim();
    req.body.email = email.trim().toLowerCase();
    return next();
  } catch (error) {
    return next(error);
  }
}

function validateLogin(req, _res, next) {
  try {
    const { email, password } = req.body || {};
    const errors = [];

    if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      errors.push({ field: 'email', message: 'A valid email address is required' });
    }

    if (typeof password !== 'string' || password.length === 0) {
      errors.push({ field: 'password', message: 'Password is required' });
    }

    if (errors.length > 0) {
      return next(new AppError(errors[0].message, 400, errors));
    }

    req.body.email = email.trim().toLowerCase();
    return next();
  } catch (error) {
    return next(error);
  }
}

function validateForgotPassword(req, _res, next) {
  try {
    const { email } = req.body || {};

    if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      return next(
        new AppError('A valid email address is required', 400, [
          { field: 'email', message: 'A valid email address is required' },
        ])
      );
    }

    req.body.email = email.trim().toLowerCase();
    return next();
  } catch (error) {
    return next(error);
  }
}

function validateResetPassword(req, _res, next) {
  try {
    const { token, newPassword } = req.body || {};
    const errors = [];

    if (typeof token !== 'string' || token.trim().length < 16) {
      errors.push({ field: 'token', message: 'A valid reset token is required' });
    }

    const passwordError = getPasswordValidationError(newPassword);
    if (passwordError) {
      errors.push({ field: 'newPassword', message: passwordError });
    }

    if (errors.length > 0) {
      return next(new AppError(errors[0].message, 400, errors));
    }

    req.body.token = token.trim();
    return next();
  } catch (error) {
    return next(error);
  }
}

function validateUserStatus(req, _res, next) {
  try {
    const { userId } = req.params;
    const { isDisabled } = req.body || {};
    const errors = [];

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      errors.push({ field: 'userId', message: 'Invalid user ID format' });
    }

    if (typeof isDisabled !== 'boolean') {
      errors.push({ field: 'isDisabled', message: 'isDisabled must be a boolean' });
    }

    if (errors.length > 0) {
      return next(new AppError(errors[0].message, 400, errors));
    }

    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getPasswordValidationError,
  validateSignup,
  validateLogin,
  validateForgotPassword,
  validateResetPassword,
  validateUserStatus,
};
