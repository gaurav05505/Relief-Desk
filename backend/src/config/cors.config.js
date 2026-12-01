import { isProduction, parseClientUrls } from './env.config.js';

const LOCALHOST_ORIGIN_REGEX = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

export const ALLOWED_CORS_METHODS = [
    'GET',
    'POST',
    'PATCH',
    'PUT',
    'DELETE',
    'OPTIONS',
];

export const ALLOWED_CORS_HEADERS = [
    'Authorization',
    'Content-Type',
    'x-org-id',
];

export const isOriginAllowed = (origin) => {
    // Allow non-browser / same-server calls (health checks, CLI, server-to-server)
    if (!origin) {
        return true;
    }

    const normalizedOrigin = String(origin).trim().replace(/\/+$/, '');
    const allowedOrigins = parseClientUrls();
    if (allowedOrigins.includes(normalizedOrigin)) {
        return true;
    }

    if (!isProduction() && LOCALHOST_ORIGIN_REGEX.test(normalizedOrigin)) {
        return true;
    }

    return false;
};

export const corsOriginValidator = (origin, callback) => {
    if (isOriginAllowed(origin)) {
        return callback(null, true);
    }

    const error = new Error('Origin not allowed by CORS');
    error.statusCode = 403;
    return callback(error);
};

export const corsOptions = {
    origin: corsOriginValidator,
    methods: ALLOWED_CORS_METHODS,
    allowedHeaders: ALLOWED_CORS_HEADERS,
    credentials: true,
    optionsSuccessStatus: 204,
};

export const socketCorsOptions = {
    origin: corsOriginValidator,
    methods: ALLOWED_CORS_METHODS,
    allowedHeaders: ALLOWED_CORS_HEADERS,
    credentials: true,
};
