const ALWAYS_REQUIRED_ENV = [
    'JWT_SECRET',
    'REDIS_URL',
    'NVIDIA_API_KEY',
    'NVIDIA_BASE_URL',
    'NVIDIA_MODEL',
];

const PRODUCTION_REQUIRED_ENV = [
    'NODE_ENV',
    'PORT',
    'MONGODB_URI',
    'CLIENT_URL',
];

export const isProduction = () => process.env.NODE_ENV === 'production';

export const parseClientUrls = (rawClientUrl = process.env.CLIENT_URL) => {
    if (typeof rawClientUrl !== 'string' || !rawClientUrl.trim()) {
        return [];
    }

    return rawClientUrl
        .split(',')
        .map((entry) => entry.trim().replace(/\/+$/, ''))
        .filter(Boolean);
};

export const validateEnvironment = () => {
    const missing = [];

    for (const key of ALWAYS_REQUIRED_ENV) {
        if (typeof process.env[key] !== 'string' || !process.env[key].trim()) {
            missing.push(key);
        }
    }

    if (isProduction()) {
        for (const key of PRODUCTION_REQUIRED_ENV) {
            if (typeof process.env[key] !== 'string' || !process.env[key].trim()) {
                missing.push(key);
            }
        }
    }

    if (missing.length > 0) {
        throw new Error(
            `Missing required environment variables: ${[...new Set(missing)].join(', ')}`
        );
    }

    if (process.env.PORT !== undefined && process.env.PORT !== '') {
        const parsedPort = Number(process.env.PORT);
        if (!Number.isInteger(parsedPort) || parsedPort <= 0 || parsedPort > 65535) {
            throw new Error(`Invalid PORT environment variable: ${process.env.PORT}`);
        }
    }

    if (isProduction() && parseClientUrls().length === 0) {
        throw new Error(
            'CLIENT_URL must contain at least one valid origin when NODE_ENV=production'
        );
    }
};
