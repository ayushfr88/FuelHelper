let warnedFallback = false;

/**
 * Return the JWT signing secret, warning once in development if the fallback is used.
 */
function getJwtSecret() {
    if (process.env.JWT_SECRET) {
        return process.env.JWT_SECRET;
    }
    if (process.env.NODE_ENV === 'production') {
        throw new Error('JWT_SECRET environment variable must be set in production');
    }
    if (!warnedFallback) {
        console.warn('Warning: JWT_SECRET is not set; using development fallback secret.');
        warnedFallback = true;
    }
    return 'fuelhelper_dev_fallback_secret';
}

module.exports = { getJwtSecret };
