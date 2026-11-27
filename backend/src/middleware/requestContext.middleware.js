import crypto from 'crypto';

export const attachRequestContext = (req, res, next) => {
    const incomingId =
        typeof req.headers['x-request-id'] === 'string' &&
        req.headers['x-request-id'].trim()
            ? req.headers['x-request-id'].trim().slice(0, 128)
            : crypto.randomUUID();

    req.requestContext = {
        requestId: incomingId,
        source: 'api',
        ipAddress: req.ip || req.socket?.remoteAddress || null,
        userAgent:
            typeof req.headers['user-agent'] === 'string'
                ? req.headers['user-agent'].slice(0, 500)
                : null,
    };

    res.setHeader('X-Request-Id', incomingId);
    return next();
};
