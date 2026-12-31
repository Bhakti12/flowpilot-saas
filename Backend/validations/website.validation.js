const mongoose = require('mongoose');
const { AppError } = require('../configs/error_handler');

const SCHEDULES = ['daily', 'hourly', '15m'];

function validateWebsiteIdParam(req, _res, next) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.websiteId)) {
      return next(new AppError('Invalid website ID format', 400));
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

function validateRunIdParam(req, _res, next) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.websiteId)) {
      return next(new AppError('Invalid website ID format', 400));
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.runId)) {
      return next(new AppError('Invalid audit run ID format', 400));
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

function validateCreateWebsite(req, _res, next) {
  try {
    const { url, name, schedule } = req.body || {};
    const errors = [];

    if (typeof url !== 'string' || !url.trim()) {
      errors.push({ field: 'url', message: 'Website URL is required' });
    }

    if (name !== undefined && (typeof name !== 'string' || name.trim().length > 100)) {
      errors.push({ field: 'name', message: 'Website name must be 100 characters or fewer' });
    }

    if (schedule !== undefined && (typeof schedule !== 'string' || !SCHEDULES.includes(schedule))) {
      errors.push({
        field: 'schedule',
        message: `Schedule must be one of: ${SCHEDULES.join(', ')}`,
      });
    }

    if (errors.length > 0) {
      return next(new AppError(errors[0].message, 400, errors));
    }

    req.body.url = url.trim();
    if (typeof name === 'string') {
      req.body.name = name.trim();
    }
    req.body.schedule = schedule || 'daily';
    return next();
  } catch (error) {
    return next(error);
  }
}

function validateUpdateWebsite(req, _res, next) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.websiteId)) {
      return next(new AppError('Invalid website ID format', 400));
    }

    const { name, schedule, isActive } = req.body || {};
    const errors = [];

    if (name === undefined && schedule === undefined && isActive === undefined) {
      errors.push({ field: 'body', message: 'Provide at least one field to update' });
    }

    if (name !== undefined && (typeof name !== 'string' || name.trim().length > 100)) {
      errors.push({ field: 'name', message: 'Website name must be 100 characters or fewer' });
    }

    if (schedule !== undefined && (typeof schedule !== 'string' || !SCHEDULES.includes(schedule))) {
      errors.push({
        field: 'schedule',
        message: `Schedule must be one of: ${SCHEDULES.join(', ')}`,
      });
    }

    if (isActive !== undefined && typeof isActive !== 'boolean') {
      errors.push({ field: 'isActive', message: 'isActive must be a boolean' });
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
  validateWebsiteIdParam,
  validateRunIdParam,
  validateCreateWebsite,
  validateUpdateWebsite,
};
