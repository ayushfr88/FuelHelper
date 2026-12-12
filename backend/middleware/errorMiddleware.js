/**
 * Handle unmatched API routes with a consistent JSON 404 response.
 */
function notFound(req, res) {
    res.status(404).json({ message: `Route not found: ${req.originalUrl}` });
}

/**
 * Central Express error handler for Mongoose cast/validation/duplicate errors and unexpected failures.
 */
function errorHandler(err, req, res, _next) {
    if (err.name === 'CastError') {
        return res.status(400).json({ message: 'Invalid resource identifier' });
    }
    if (err.name === 'ValidationError') {
        const messages = Object.values(err.errors).map((e) => e.message);
        return res.status(400).json({ message: messages.join(', ') });
    }
    if (err.code === 11000) {
        return res.status(409).json({ message: 'Duplicate record already exists' });
    }

    const statusCode = err.statusCode || 500;
    res.status(statusCode).json({
        message: err.message || 'Internal Server Error'
    });
}

module.exports = { notFound, errorHandler };
