
import { Queue } from 'bullmq';
import redisConnection from '../config/redis.config.js';

const emergencyQueue = new Queue('emergency-processing', {
    connection: redisConnection,

    defaultJobOptions: {
        attempts: 3,

        backoff: {
            type: 'exponential',
            delay: 2000,
        },

        removeOnComplete: 100,
        removeOnFail: 500,
    },
});

emergencyQueue.on('error', (error) => {
    console.error('[Emergency Queue] Error:', error.message);
});

export default emergencyQueue;
