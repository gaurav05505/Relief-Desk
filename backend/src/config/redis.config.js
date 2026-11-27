import IORedis from 'ioredis';

if (!process.env.REDIS_URL) {
    throw new Error('REDIS_URL is missing from environment variables');
}

const redisConnection = new IORedis(
    process.env.REDIS_URL,
    {
        maxRetriesPerRequest: null,
        enableReadyCheck: true,
        connectTimeout: 10000,
    }
);

redisConnection.on('connect', () => {
    console.log('[Redis] Connecting...');
});

redisConnection.on('ready', () => {
    console.log('[Redis] Connection ready');
});

redisConnection.on('error', (error) => {
    console.error('[Redis] Error:', error.message);
});

redisConnection.on('close', () => {
    console.log('[Redis] Connection closed');
});

export default redisConnection;
