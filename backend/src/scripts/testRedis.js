
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import IORedis from 'ioredis';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({
    path: path.resolve(__dirname, '../../.env'),
});

const redis = new IORedis(process.env.REDIS_URL, {
    maxRetriesPerRequest: null,
    connectTimeout: 10000,
});

const testRedis = async () => {
    try {
        const result = await redis.ping();

        console.log('Redis connection successful!');
        console.log('PING response:', result);

    } catch (error) {
        console.error('Redis connection failed:', error.message);

    } finally {
        await redis.quit();
    }
};

testRedis();
