
import { Worker } from 'bullmq';
import redisConnection from '../config/redis.config.js';

const QUEUE_NAME = 'emergency-processing';

export const createEmergencyWorker = (processEmergencyMessage) => {
    if (typeof processEmergencyMessage !== 'function') {
        throw new Error('Emergency job processor must be a function');
    }

    const worker = new Worker(
        QUEUE_NAME,

        async (job) => {
            console.log(`[Worker] Processing job: ${job.id}`);

            const { messageId } = job.data;

            if (!messageId) {
                throw new Error('Message ID is missing from job data');
            }

            const result = await processEmergencyMessage(messageId, {
                requestContext: {
                    source: 'worker',
                    requestId: `job-${job.id}`,
                },
            });

            console.log(`[Worker] Completed job: ${job.id}`);

            return result;
        },

        {
            connection: redisConnection,
            concurrency: 5,
        }
    );

    worker.on('completed', (job) => {
        console.log(`[Worker] Job ${job.id} completed`);
    });

    worker.on('failed', (job, error) => {
        console.error(
            `[Worker] Job ${job?.id} failed:`,
            error.message
        );
    });

    worker.on('error', (error) => {
        console.error('[Worker] Error:', error.message);
    });

    console.log('[Worker] Emergency worker initialized');

    return worker;
};
