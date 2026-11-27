export const createRateLimiter = ({
    windowMs = 60_000,
    max = 120,
    message = 'Too many requests, please try again later',
} = {}) => {
    const hits = new Map();

    return (req, res, next) => {
        const key = req.user?._id?.toString() || req.ip || 'anonymous';
        const now = Date.now();
        const entry = hits.get(key);

        if (!entry || now >= entry.resetAt) {
            hits.set(key, { count: 1, resetAt: now + windowMs });
            // Bound memory footprint if many distinct keys accumulate
            if (hits.size > 5000) {
                for (const [k, v] of hits.entries()) {
                    if (now >= v.resetAt) {
                        hits.delete(k);
                    }
                }
            }
            return next();
        }

        if (entry.count >= max) {
            const retryAfterSeconds = Math.max(
                1,
                Math.ceil((entry.resetAt - now) / 1000)
            );
            res.setHeader('Retry-After', String(retryAfterSeconds));
            return res.status(429).json({
                success: false,
                message,
            });
        }

        entry.count += 1;
        return next();
    };
};
