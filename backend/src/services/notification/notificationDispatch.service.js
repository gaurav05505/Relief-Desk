import User from '../../models/User.model.js';
import {
    createBulkNotifications,
    createNotification,
    sanitizeFailureReason,
} from './notification.service.js';

const mapUrgencyToPriority = (urgency) => {
    switch (urgency) {
        case 'critical':
            return 'critical';
        case 'high':
            return 'high';
        case 'low':
            return 'low';
        default:
            return 'normal';
    }
};

const findOrgCoordinatorIds = async (orgId) => {
    if (!orgId) return [];
    const users = await User.find({
        orgIds: orgId,
        role: { $in: ['admin', 'coordinator'] },
    })
        .select('_id')
        .lean();

    return users.map((u) => u._id.toString());
};

export const notifyIncidentEvent = async ({
    orgId,
    incident,
    type,
    actorId = null,
    title,
    message,
    priority = null,
    metadata = {},
    idempotencyKeyPrefix = null,
}) => {
    try {
        const recipientIds = await findOrgCoordinatorIds(orgId);
        if (recipientIds.length === 0) {
            return { createdCount: 0, notifications: [] };
        }

        return await createBulkNotifications({
            orgId,
            recipientIds,
            actorId,
            type,
            title,
            message,
            entityType: 'Incident',
            entityId: incident?._id || null,
            priority: priority || mapUrgencyToPriority(incident?.urgency),
            metadata: {
                incidentId: incident?._id?.toString() || null,
                incidentType: incident?.type || null,
                urgency: incident?.urgency || null,
                status: incident?.status || null,
                reviewStatus: incident?.reviewStatus || null,
                ...metadata,
            },
            idempotencyKeyPrefix,
        });
    } catch (error) {
        console.error(
            `[Notification Dispatch] Incident event ${type} failed:`,
            sanitizeFailureReason(error?.message)
        );
        return { createdCount: 0, notifications: [], error: error?.message };
    }
};

export const notifyAssignmentLifecycleEvent = async ({
    assignment,
    volunteerUserId = null,
    type,
    actorId = null,
    title,
    message,
    priority = 'normal',
    notifyCoordinators = false,
    notifyVolunteer = false,
    metadata = {},
    idempotencyKeyPrefix = null,
}) => {
    try {
        const recipientSet = new Set();

        if (notifyVolunteer && volunteerUserId) {
            recipientSet.add(volunteerUserId.toString());
        }

        if (notifyCoordinators && assignment?.orgId) {
            const coordIds = await findOrgCoordinatorIds(assignment.orgId);
            for (const id of coordIds) {
                recipientSet.add(id);
            }
            if (assignment.assignedBy) {
                recipientSet.add(assignment.assignedBy.toString());
            }
        }

        const recipientIds = Array.from(recipientSet);
        if (recipientIds.length === 0) {
            return { createdCount: 0, notifications: [] };
        }

        return await createBulkNotifications({
            orgId: assignment.orgId,
            recipientIds,
            actorId,
            type,
            title,
            message,
            entityType: 'Assignment',
            entityId: assignment._id,
            priority,
            metadata: {
                assignmentId: assignment._id.toString(),
                incidentId: assignment.incidentId?.toString() || null,
                volunteerId: assignment.volunteerId?.toString() || null,
                status: assignment.status,
                ...metadata,
            },
            idempotencyKeyPrefix,
        });
    } catch (error) {
        console.error(
            `[Notification Dispatch] Assignment event ${type} failed:`,
            sanitizeFailureReason(error?.message)
        );
        return { createdCount: 0, notifications: [], error: error?.message };
    }
};

export const notifyVolunteerAssigned = async ({
    volunteer,
    assignment,
    actorId = null,
    idempotencyKey = null,
}) => {
    try {
        if (!volunteer?.userId) {
            return { created: false, notification: null };
        }

        return await createNotification({
            orgId: volunteer.orgId,
            recipientId: volunteer.userId,
            actorId,
            type: 'VOLUNTEER_ASSIGNED',
            title: 'You have been assigned to an incident',
            message: `Assignment ${assignment?._id || ''} is active for your organization.`,
            entityType: 'Volunteer',
            entityId: volunteer._id,
            priority: 'high',
            metadata: {
                volunteerId: volunteer._id.toString(),
                assignmentId: assignment?._id?.toString() || null,
                incidentId: assignment?.incidentId?.toString() || null,
            },
            idempotencyKey,
        });
    } catch (error) {
        console.error(
            '[Notification Dispatch] Volunteer assigned notification failed:',
            sanitizeFailureReason(error?.message)
        );
        return { created: false, notification: null };
    }
};

export const notifyVolunteerAvailabilityChanged = async ({
    volunteer,
    previousAvailability,
    newAvailability,
    actorId = null,
    idempotencyKeyPrefix = null,
}) => {
    try {
        const resolvedOrgId = volunteer?.orgId?._id || volunteer?.orgId || null;
        const recipientIds = await findOrgCoordinatorIds(resolvedOrgId);
        if (recipientIds.length === 0) {
            return { createdCount: 0, notifications: [] };
        }

        return await createBulkNotifications({
            orgId: resolvedOrgId,
            recipientIds,
            actorId,
            type: 'VOLUNTEER_AVAILABILITY_CHANGED',
            title: 'Volunteer availability updated',
            message: `${volunteer.name || 'A volunteer'} changed availability from ${previousAvailability} to ${newAvailability}.`,
            entityType: 'Volunteer',
            entityId: volunteer._id,
            priority: 'low',
            metadata: {
                volunteerId: volunteer._id.toString(),
                previousAvailability,
                newAvailability,
            },
            idempotencyKeyPrefix,
        });
    } catch (error) {
        console.error(
            '[Notification Dispatch] Volunteer availability notification failed:',
            sanitizeFailureReason(error?.message)
        );
        return { createdCount: 0, notifications: [] };
    }
};

export const notifyProcessingFailure = async ({
    orgId,
    messageId = null,
    reason,
    idempotencyKeyPrefix = null,
}) => {
    try {
        const recipientIds = await findOrgCoordinatorIds(orgId);
        if (recipientIds.length === 0) {
            return { createdCount: 0, notifications: [] };
        }

        const safeReason = sanitizeFailureReason(reason);

        return await createBulkNotifications({
            orgId,
            recipientIds,
            actorId: null,
            type: 'PROCESSING_FAILED',
            title: 'Emergency message processing failed',
            message: `Automated triage could not process an incoming report: ${safeReason}`,
            entityType: messageId ? 'Message' : 'System',
            entityId: messageId || null,
            priority: 'high',
            metadata: {
                messageId: messageId ? messageId.toString() : null,
                failureReason: safeReason,
            },
            idempotencyKeyPrefix:
                idempotencyKeyPrefix ||
                (messageId ? `proc-fail:${messageId.toString()}` : null),
        });
    } catch (error) {
        console.error(
            '[Notification Dispatch] Processing failure alert failed:',
            sanitizeFailureReason(error?.message)
        );
        return { createdCount: 0, notifications: [] };
    }
};

export const notifySystemAlert = async ({
    orgId,
    title,
    message,
    priority = 'high',
    entityType = 'System',
    entityId = null,
    metadata = {},
    idempotencyKeyPrefix = null,
}) => {
    try {
        const recipientIds = await findOrgCoordinatorIds(orgId);
        if (recipientIds.length === 0) {
            return { createdCount: 0, notifications: [] };
        }

        return await createBulkNotifications({
            orgId,
            recipientIds,
            actorId: null,
            type: 'SYSTEM_ALERT',
            title,
            message,
            entityType,
            entityId,
            priority,
            metadata,
            idempotencyKeyPrefix,
        });
    } catch (error) {
        console.error(
            '[Notification Dispatch] System alert failed:',
            sanitizeFailureReason(error?.message)
        );
        return { createdCount: 0, notifications: [] };
    }
};

export const notifyResourceFulfillmentEvent = async ({
    fulfillment,
    incident = null,
    type,
    actorId = null,
    title,
    message,
    priority = 'normal',
    notifyCoordinators = false,
    notifySubmitter = false,
    metadata = {},
    idempotencyKeyPrefix = null,
}) => {
    try {
        const recipientSet = new Set();

        if (notifySubmitter && fulfillment?.fulfilledBy) {
            recipientSet.add(fulfillment.fulfilledBy.toString());
        }

        if (notifyCoordinators && fulfillment?.orgId) {
            const coordIds = await findOrgCoordinatorIds(fulfillment.orgId);
            for (const id of coordIds) {
                if (!actorId || id !== actorId.toString()) {
                    recipientSet.add(id);
                }
            }
            // If actor is the only coordinator in org and no other coordinators exist, still skip self-noise unless desired
        }

        const recipientIds = Array.from(recipientSet);
        if (recipientIds.length === 0) {
            return { createdCount: 0, notifications: [] };
        }

        const safeMeta = {
            fulfillmentId: fulfillment._id.toString(),
            incidentId: fulfillment.incidentId?.toString() || null,
            incidentSummary: incident?.summary || null,
            resourceType: fulfillment.resourceType,
            quantity: fulfillment.quantity,
            unit: fulfillment.unit,
            sourceType: fulfillment.sourceType,
            status: fulfillment.status,
            ...metadata,
        };

        if (typeof safeMeta.rejectionReason === 'string') {
            safeMeta.rejectionReason = sanitizeFailureReason(
                safeMeta.rejectionReason
            );
        }

        return await createBulkNotifications({
            orgId: fulfillment.orgId,
            recipientIds,
            actorId,
            type,
            title,
            message,
            entityType: 'Resource',
            entityId: fulfillment._id,
            priority,
            metadata: safeMeta,
            idempotencyKeyPrefix,
        });
    } catch (error) {
        console.error(
            `[Notification Dispatch] Resource fulfillment event ${type} failed:`,
            sanitizeFailureReason(error?.message)
        );
        return { createdCount: 0, notifications: [], error: error?.message };
    }
};
