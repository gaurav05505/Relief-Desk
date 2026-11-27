import notificationQueue from '../../queues/notification.queue.js';

export const ASSIGNMENT_EVENTS = {
    CREATED: 'assignment.created',
    ACCEPTED: 'assignment.accepted',
    REJECTED: 'assignment.rejected',
    STARTED: 'assignment.started',
    COMPLETED: 'assignment.completed',
    CANCELLED: 'assignment.cancelled',
};

const VALID_EVENT_SET = new Set(Object.values(ASSIGNMENT_EVENTS));

export const publishAssignmentEvent = async ({
    eventType,
    assignment,
    actorId = null,
    metadata = {},
    queue = notificationQueue,
}) => {
    if (!VALID_EVENT_SET.has(eventType)) {
        throw new Error(`Unsupported assignment event type: ${eventType}`);
    }

    if (!assignment?._id) {
        throw new Error('Assignment is required to publish notification event');
    }

    const assignmentId = assignment._id.toString();
    const jobId = `assignment-evt-${assignmentId}-${eventType}`;

    const payload = {
        eventType,
        assignmentId,
        incidentId: assignment.incidentId?.toString() || null,
        volunteerId: assignment.volunteerId?.toString() || null,
        orgId: assignment.orgId?.toString() || null,
        status: assignment.status,
        actorId: actorId ? actorId.toString() : null,
        metadata,
        occurredAt: new Date().toISOString(),
    };

    try {
        await queue.add(eventType, payload, { jobId });
        return { queued: true, jobId, eventType };
    } catch (error) {
        console.error(
            `[Notification] Failed to enqueue ${eventType} for assignment ${assignmentId}:`,
            error.message
        );
        return { queued: false, jobId, eventType, error: error.message };
    }
};
