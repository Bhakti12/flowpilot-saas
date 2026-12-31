function sendSuccess(res, { statusCode = 200, message = 'Success', data = null, meta } = {}) {
  const payload = {
    success: true,
    statusCode,
    message,
    data,
  };

  if (meta !== undefined) {
    payload.meta = meta;
  }

  return res.status(statusCode).json(payload);
}

function sendError(res, { statusCode = 500, message = 'Internal Server Error', errors, stack } = {}) {
  const payload = {
    success: false,
    statusCode,
    message,
  };

  if (errors !== undefined) {
    payload.errors = errors;
  }

  if (stack !== undefined) {
    payload.stack = stack;
  }

  return res.status(statusCode).json(payload);
}

module.exports = {
  sendSuccess,
  sendError,
};
