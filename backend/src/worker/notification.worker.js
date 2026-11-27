import { Worker } from 'bullmq';
import redisConnection from '../config/redis.config.js';
import { NOTIFICATION_QUEUE_NAME } from '../queues/notification.queue.js';
import {
    deliverPersistedNotification,
    sanitizeFailureReason,
} from '../services/notification/notification.service.js';

const defaultNotificationProcessor = async (job) => {
    if (
        job.name === 'deliver-notification' ||
        job.data?.notificationId
    ) {
        return deliverPersistedNotification(job.data.notificationId, {
            attemptNumber: (job.attemptsMade || 0) + 1,
            maxAttempts: job.opts?.attempts || 3,
        });
    }

    const { eventType, assignmentId, incidentId, volunteerId, orgId, status } =
        job.data || {};

    console.log(
        `[Notification Worker] Dispatched ${eventType} (assignment=${assignmentId}, incident=${incidentId}, volunteer=${volunteerId}, org=${orgId}, status=${status})`
    );

    return { delivered: true, eventType, assignmentId };
};

export const createNotificationWorker = (
    processor = defaultNotificationProcessor,
    { queueName = NOTIFICATION_QUEUE_NAME } = {}
) => {
    if (typeof processor !== 'function') {
        throw new Error('Notification processor must be a function');
    }

    const worker = new Worker(
        queueName,
        async (job) => processor(job),
        {
            connection: redisConnection,
            concurrency: 5,
        }
    );

    worker.on('failed', (job, error) => {
        console.error(
            `[Notification Worker] Job ${job?.id} failed:`,
            sanitizeFailureReason(error?.message)
        );
    });

    worker.on('error', (error) => {
        console.error(
            '[Notification Worker] Error:',
            sanitizeFailureReason(error?.message)
        );
    });

    console.log('[Notification Worker] Notification delivery worker initialized');

    return worker;
};
