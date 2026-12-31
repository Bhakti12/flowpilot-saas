const envConfig = require('./env_config');
const { sendError } = require('./response');

class AppError extends Error {
  constructor(message, statusCode = 500, errors) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.errors = errors;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function notFoundHandler(req, _res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
}

function normalizeError(err) {
  if (!err || typeof err !== 'object') {
    return {
      statusCode: 500,
      message: 'Internal Server Error',
    };
  }

  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      message: err.message,
      errors: err.errors,
    };
  }

  if (err.name === 'ValidationError' && err.errors) {
    const errors = Object.values(err.errors).map((item) => ({
      field: item.path,
      message: item.message,
    }));
    return {
      statusCode: 400,
      message: 'Validation failed',
      errors,
    };
  }

  if (err.name === 'CastError') {
    return {
      statusCode: 400,
      message: `Invalid ${err.path}: ${err.value}`,
    };
  }

  if (err.code === 11000) {
    const fields = err.keyValue ? Object.keys(err.keyValue).join(', ') : 'field';
    return {
      statusCode: 409,
      message: `Duplicate value for ${fields}`,
    };
  }

  if (err.name === 'TokenExpiredError') {
    return {
      statusCode: 401,
      message: 'Authentication token expired',
    };
  }

  if (err.name === 'JsonWebTokenError' || err.name === 'NotBeforeError') {
    return {
      statusCode: 401,
      message: 'Invalid authentication token',
    };
  }

  if (err.name === 'MongoNetworkError' || err.name === 'MongoServerSelectionError') {
    return {
      statusCode: 503,
      message: 'Database service temporarily unavailable',
    };
  }

  if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return {
      statusCode: 400,
      message: 'Invalid JSON payload',
    };
  }

  if (err.type === 'entity.too.large') {
    return {
      statusCode: 413,
      message: 'Request payload is too large',
    };
  }

  const statusCode = err.statusCode || err.status || 500;
  return {
    statusCode,
    message: err.message || 'Internal Server Error',
    errors: err.errors,
  };
}

function errorHandler(err, _req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  const { statusCode, message, errors } = normalizeError(err);

  if (statusCode >= 500) {
    console.error(err);
  }

  return sendError(res, {
    statusCode,
    message,
    errors,
    stack: envConfig.isProduction ? undefined : err.stack,
  });
}

module.exports = {
  AppError,
  asyncHandler,
  notFoundHandler,
  errorHandler,
};
