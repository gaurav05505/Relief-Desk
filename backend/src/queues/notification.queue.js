import { Queue } from 'bullmq';
import redisConnection from '../config/redis.config.js';

export const NOTIFICATION_QUEUE_NAME = 'assignment-notifications';

const notificationQueue = new Queue(NOTIFICATION_QUEUE_NAME, {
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

notificationQueue.on('error', (error) => {
    console.error('[Notification Queue] Error:', error.message);
});

export default notificationQueue;
