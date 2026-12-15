function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  const statusCode = error.statusCode
    || error.status
    || (error.type === "entity.parse.failed" || error.name === "ValidationError" || error.name === "CastError" ? 400 : error.code === 11000 ? 409 : 500);

  if (statusCode >= 500) {
    console.error(error);
  }

  return res.status(statusCode).json({
    success: false,
    message: statusCode >= 500 && !error.expose
      ? "Internal server error"
      : error.type === "entity.too.large" || statusCode === 413
        ? "Content or attachment is too large (max 25 MB). Please compress inline images or split large contact batches."
      : error.type === "entity.parse.failed"
        ? "Request body contains invalid JSON."
        : error.code === 11000
          ? "A record with this value already exists."
          : error.message,
  });
}

module.exports = { errorHandler, notFoundHandler };
