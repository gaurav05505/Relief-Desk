import mongoose from 'mongoose';
import Notification, {
    NOTIFICATION_DELIVERY_STATUSES,
    NOTIFICATION_ENTITY_TYPES,
    NOTIFICATION_PRIORITIES,
    NOTIFICATION_TYPES,
} from '../../models/Notification.model.js';
import User from '../../models/User.model.js';
import notificationQueue from '../../queues/notification.queue.js';
import {
    emitToUserRoom,
    getSocketServer,
} from '../../realtime/socket.js';

export class NotificationError extends Error {
    constructor(message, statusCode = 400) {
        super(message);
        this.name = 'NotificationError';
        this.statusCode = statusCode;
    }
}

const SENSITIVE_KEY_PATTERN =
    /password|token|secret|authorization|cookie|rawtext|victimmessage|audiourl|phone|email/i;

export const sanitizeNotificationMetadata = (value, depth = 0) => {
    if (value === null || value === undefined) {
        return {};
    }
    if (depth > 4) {
        return undefined;
    }
    if (Array.isArray(value)) {
        return value
            .slice(0, 50)
            .map((item) => sanitizeValue(item, depth + 1))
            .filter((item) => item !== undefined);
    }
    if (typeof value === 'object') {
        if (value instanceof Date) {
            return value.toISOString();
        }
        if (value instanceof mongoose.Types.ObjectId) {
            return value.toString();
        }
        const out = {};
        for (const [key, val] of Object.entries(value)) {
            if (SENSITIVE_KEY_PATTERN.test(key)) {
                continue;
            }
            const cleaned = sanitizeValue(val, depth + 1);
            if (cleaned !== undefined) {
                out[key] = cleaned;
            }
        }
        return out;
    }
    return {};
};

const sanitizeValue = (value, depth) => {
    if (value === null || value === undefined) return value;
    if (depth > 4) return undefined;
    if (typeof value === 'string') return value.slice(0, 500);
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (value instanceof Date) return value.toISOString();
    if (value instanceof mongoose.Types.ObjectId) return value.toString();
    if (Array.isArray(value)) {
        return value
            .slice(0, 50)
            .map((item) => sanitizeValue(item, depth + 1))
            .filter((item) => item !== undefined);
    }
    if (typeof value === 'object') {
        return sanitizeNotificationMetadata(value, depth);
    }
    return undefined;
};

export const sanitizeFailureReason = (reason) => {
    if (!reason || typeof reason !== 'string') {
        return 'Notification delivery failed';
    }
    return reason
        .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
        .replace(/mongodb(\+srv)?:\/\/\S+/gi, '[REDACTED_URI]')
        .replace(/redis(s)?:\/\/\S+/gi, '[REDACTED_URI]')
        .trim()
        .slice(0, 500);
};

const formatNotification = (doc) => {
    const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
    return {
        _id: obj._id,
        orgId: obj.orgId,
        recipientId: obj.recipientId,
        actorId: obj.actorId || null,
        type: obj.type,
        title: obj.title,
        message: obj.message,
        entityType: obj.entityType,
        entityId: obj.entityId || null,
        priority: obj.priority,
        isRead: Boolean(obj.isRead),
        readAt: obj.readAt || null,
        deliveryStatus: obj.deliveryStatus,
        emittedAt: obj.emittedAt || null,
        deliveredAt: obj.deliveredAt || null,
        acknowledgedAt: obj.acknowledgedAt || null,
        deliveryAttempts: obj.deliveryAttempts || 0,
        failureReason: obj.failureReason || null,
        metadata: obj.metadata || {},
        createdAt: obj.createdAt,
        updatedAt: obj.updatedAt,
    };
};

const assertAuthorizedUser = (user) => {
    if (!user?._id || !mongoose.isValidObjectId(user._id)) {
        throw new NotificationError('Authentication required', 401);
    }

    const rawOrgIds = Array.isArray(user.orgIds) ? user.orgIds : [];
    const orgIds = rawOrgIds
        .filter((id) => mongoose.isValidObjectId(id))
        .map((id) => new mongoose.Types.ObjectId(id.toString()));

    if (orgIds.length === 0) {
        throw new NotificationError(
            'Forbidden: user is not associated with any organization',
            403
        );
    }

    return {
        userId: new mongoose.Types.ObjectId(user._id.toString()),
        orgIds,
    };
};

const enqueueNotificationDeliveryJob = async (
    notification,
    { queue = notificationQueue } = {}
) => {
    const jobId = `notif-deliver-${notification._id.toString()}`;
    try {
        await queue.add(
            'deliver-notification',
            {
                notificationId: notification._id.toString(),
                orgId: notification.orgId.toString(),
                recipientId: notification.recipientId.toString(),
                type: notification.type,
            },
            { jobId }
        );
        return { queued: true, jobId };
    } catch (error) {
        const sanitized = sanitizeFailureReason(error?.message);
        console.error(
            `[Notification] Failed to enqueue delivery job ${jobId}:`,
            sanitized
        );
        return { queued: false, jobId, error: sanitized };
    }
};

const validateNotificationInputs = ({
    orgId,
    recipientId,
    actorId,
    type,
    title,
    message,
    entityType,
    entityId,
    priority,
}) => {
    if (!mongoose.isValidObjectId(orgId)) {
        throw new NotificationError('Invalid organization ID', 400);
    }
    if (!mongoose.isValidObjectId(recipientId)) {
        throw new NotificationError('Invalid recipient ID', 400);
    }
    if (actorId !== null && actorId !== undefined && !mongoose.isValidObjectId(actorId)) {
        throw new NotificationError('Invalid actor ID', 400);
    }
    if (entityId !== null && entityId !== undefined && !mongoose.isValidObjectId(entityId)) {
        throw new NotificationError('Invalid entity ID', 400);
    }
    if (!NOTIFICATION_TYPES.includes(type)) {
        throw new NotificationError(`Unsupported notification type: ${type}`, 400);
    }
    if (!NOTIFICATION_ENTITY_TYPES.includes(entityType)) {
        throw new NotificationError(`Unsupported entity type: ${entityType}`, 400);
    }
    if (!NOTIFICATION_PRIORITIES.includes(priority)) {
        throw new NotificationError(`Invalid priority: ${priority}`, 400);
    }
    if (typeof title !== 'string' || !title.trim()) {
        throw new NotificationError('Notification title is required', 400);
    }
    if (typeof message !== 'string' || !message.trim()) {
        throw new NotificationError('Notification message is required', 400);
    }
};

export const createNotification = async (
    {
        orgId,
        recipientId,
        actorId = null,
        type,
        title,
        message,
        entityType,
        entityId = null,
        priority = 'normal',
        metadata = {},
        idempotencyKey = null,
        enqueueDelivery = true,
    },
    deps = {}
) => {
    validateNotificationInputs({
        orgId,
        recipientId,
        actorId,
        type,
        title,
        message,
        entityType,
        entityId,
        priority,
    });

    const recipient = await User.findById(recipientId)
        .select('_id orgIds role')
        .lean();

    if (!recipient) {
        throw new NotificationError('Recipient user not found', 404);
    }

    const belongsToOrg = (recipient.orgIds || []).some(
        (id) => id.toString() === orgId.toString()
    );
    if (!belongsToOrg) {
        throw new NotificationError(
            'Forbidden: recipient does not belong to this organization',
            403
        );
    }

    const cleanIdempotencyKey =
        typeof idempotencyKey === 'string' && idempotencyKey.trim()
            ? idempotencyKey.trim().slice(0, 200)
            : null;

    if (cleanIdempotencyKey) {
        const existing = await Notification.findOne({
            recipientId,
            idempotencyKey: cleanIdempotencyKey,
        }).lean();

        if (existing) {
            return {
                notification: formatNotification(existing),
                created: false,
                duplicate: true,
            };
        }
    }

    const sanitizedMeta = sanitizeNotificationMetadata(metadata);

    let createdDoc;
    try {
        createdDoc = await Notification.create({
            orgId,
            recipientId,
            actorId: actorId || null,
            type,
            title: title.trim().slice(0, 200),
            message: message.trim().slice(0, 1000),
            entityType,
            entityId: entityId || null,
            priority,
            isRead: false,
            readAt: null,
            deliveryStatus: 'pending',
            metadata: sanitizedMeta,
            ...(cleanIdempotencyKey ? { idempotencyKey: cleanIdempotencyKey } : {}),
        });
    } catch (error) {
        if (error?.code === 11000 && cleanIdempotencyKey) {
            const existing = await Notification.findOne({
                recipientId,
                idempotencyKey: cleanIdempotencyKey,
            }).lean();
            if (existing) {
                return {
                    notification: formatNotification(existing),
                    created: false,
                    duplicate: true,
                };
            }
        }
        throw error;
    }

    if (enqueueDelivery) {
        await enqueueNotificationDeliveryJob(createdDoc, {
            queue: deps.queue || notificationQueue,
        });
    }

    return {
        notification: formatNotification(createdDoc),
        created: true,
        duplicate: false,
    };
};

export const createBulkNotifications = async (
    {
        orgId,
        recipientIds = [],
        actorId = null,
        type,
        title,
        message,
        entityType,
        entityId = null,
        priority = 'normal',
        metadata = {},
        idempotencyKeyPrefix = null,
        enqueueDelivery = true,
    },
    deps = {}
) => {
    if (!mongoose.isValidObjectId(orgId)) {
        throw new NotificationError('Invalid organization ID', 400);
    }

    const uniqueIds = Array.from(
        new Set((recipientIds || []).map((id) => id?.toString()).filter(Boolean))
    );

    if (uniqueIds.length === 0) {
        return {
            notifications: [],
            createdCount: 0,
            duplicateCount: 0,
        };
    }

    for (const id of uniqueIds) {
        if (!mongoose.isValidObjectId(id)) {
            throw new NotificationError(`Invalid recipient ID: ${id}`, 400);
        }
    }

    validateNotificationInputs({
        orgId,
        recipientId: uniqueIds[0],
        actorId,
        type,
        title,
        message,
        entityType,
        entityId,
        priority,
    });

    const users = await User.find({ _id: { $in: uniqueIds } })
        .select('_id orgIds')
        .lean();

    if (users.length !== uniqueIds.length) {
        throw new NotificationError('One or more recipients were not found', 404);
    }

    for (const user of users) {
        const belongsToOrg = (user.orgIds || []).some(
            (id) => id.toString() === orgId.toString()
        );
        if (!belongsToOrg) {
            throw new NotificationError(
                'Forbidden: one or more recipients do not belong to this organization',
                403
            );
        }
    }

    const cleanPrefix =
        typeof idempotencyKeyPrefix === 'string' && idempotencyKeyPrefix.trim()
            ? idempotencyKeyPrefix.trim().slice(0, 160)
            : null;
    const sanitizedMeta = sanitizeNotificationMetadata(metadata);

    const results = [];
    let createdCount = 0;
    let duplicateCount = 0;

    for (const recipientId of uniqueIds) {
        const idempotencyKey = cleanPrefix
            ? `${cleanPrefix}:${recipientId}`
            : null;

        if (idempotencyKey) {
            const existing = await Notification.findOne({
                recipientId,
                idempotencyKey,
            }).lean();
            if (existing) {
                results.push(formatNotification(existing));
                duplicateCount += 1;
                continue;
            }
        }

        try {
            const created = await Notification.create({
                orgId,
                recipientId,
                actorId: actorId || null,
                type,
                title: title.trim().slice(0, 200),
                message: message.trim().slice(0, 1000),
                entityType,
                entityId: entityId || null,
                priority,
                isRead: false,
                readAt: null,
                deliveryStatus: 'pending',
                metadata: sanitizedMeta,
                ...(idempotencyKey ? { idempotencyKey } : {}),
            });

            if (enqueueDelivery) {
                await enqueueNotificationDeliveryJob(created, {
                    queue: deps.queue || notificationQueue,
                });
            }

            results.push(formatNotification(created));
            createdCount += 1;
        } catch (error) {
            if (error?.code === 11000 && idempotencyKey) {
                const existing = await Notification.findOne({
                    recipientId,
                    idempotencyKey,
                }).lean();
                if (existing) {
                    results.push(formatNotification(existing));
                    duplicateCount += 1;
                    continue;
                }
            }
            throw error;
        }
    }

    return {
        notifications: results,
        createdCount,
        duplicateCount,
    };
};

export const getUserNotifications = async ({ user, query = {} }) => {
    const { userId, orgIds } = assertAuthorizedUser(user);

    const filter = {
        recipientId: userId,
        orgId: { $in: orgIds },
    };

    if (query.unreadOnly === true) {
        filter.isRead = false;
    }
    if (query.type) {
        filter.type = query.type;
    }
    if (query.priority) {
        filter.priority = query.priority;
    }

    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;
    const sortDir = query.sortOrder === 'asc' ? 1 : -1;

    const [total, items] = await Promise.all([
        Notification.countDocuments(filter),
        Notification.find(filter)
            .sort({ createdAt: sortDir, _id: sortDir })
            .skip(skip)
            .limit(limit)
            .lean(),
    ]);

    return {
        notifications: items.map(formatNotification),
        pagination: {
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
        },
    };
};

export const getUnreadNotificationCount = async ({ user }) => {
    const { userId, orgIds } = assertAuthorizedUser(user);

    const unreadCount = await Notification.countDocuments({
        recipientId: userId,
        orgId: { $in: orgIds },
        isRead: false,
    });

    return { unreadCount };
};

export const getNotificationById = async ({ notificationId, user }) => {
    const { userId, orgIds } = assertAuthorizedUser(user);

    if (!mongoose.isValidObjectId(notificationId)) {
        throw new NotificationError('Invalid notification ID', 400);
    }

    const notification = await Notification.findById(notificationId).lean();
    if (!notification) {
        throw new NotificationError('Notification not found', 404);
    }

    if (notification.recipientId.toString() !== userId.toString()) {
        throw new NotificationError(
            'Forbidden: you do not have access to this notification',
            403
        );
    }

    const hasOrgAccess = orgIds.some(
        (id) => id.toString() === notification.orgId.toString()
    );
    if (!hasOrgAccess) {
        throw new NotificationError(
            'Forbidden: notification does not belong to your organization',
            403
        );
    }

    return formatNotification(notification);
};

export const markNotificationAsRead = async (
    { notificationId, user },
    deps = {}
) => {
    const { userId, orgIds } = assertAuthorizedUser(user);

    if (!mongoose.isValidObjectId(notificationId)) {
        throw new NotificationError('Invalid notification ID', 400);
    }

    const existing = await Notification.findById(notificationId);
    if (!existing) {
        throw new NotificationError('Notification not found', 404);
    }

    if (existing.recipientId.toString() !== userId.toString()) {
        throw new NotificationError(
            'Forbidden: you do not have access to this notification',
            403
        );
    }

    const hasOrgAccess = orgIds.some(
        (id) => id.toString() === existing.orgId.toString()
    );
    if (!hasOrgAccess) {
        throw new NotificationError(
            'Forbidden: notification does not belong to your organization',
            403
        );
    }

    const now = new Date();
    const updated =
        existing.isRead
            ? existing
            : await Notification.findOneAndUpdate(
                  {
                      _id: existing._id,
                      recipientId: userId,
                      orgId: { $in: orgIds },
                      isRead: false,
                  },
                  {
                      $set: {
                          isRead: true,
                          readAt: now,
                      },
                  },
                  { returnDocument: 'after' }
              );

    const resolved = updated || (await Notification.findById(existing._id));
    const unreadCount = await Notification.countDocuments({
        recipientId: userId,
        orgId: { $in: orgIds },
        isRead: false,
    });

    const io = deps.io ?? getSocketServer();
    if (io) {
        await emitToUserRoom({
            userId,
            event: 'notification:read',
            payload: {
                notificationId: resolved._id.toString(),
                readAt: resolved.readAt,
            },
            io,
        }).catch(() => {});
        await emitToUserRoom({
            userId,
            event: 'notification:unread-count',
            payload: { unreadCount },
            io,
        }).catch(() => {});
    }

    return {
        notification: formatNotification(resolved),
        unreadCount,
    };
};

export const markAllNotificationsAsRead = async (
    { user, filters = {} },
    deps = {}
) => {
    const { userId, orgIds } = assertAuthorizedUser(user);

    const queryFilter = {
        recipientId: userId,
        orgId: { $in: orgIds },
        isRead: false,
    };

    if (filters.type) {
        queryFilter.type = filters.type;
    }
    if (filters.priority) {
        queryFilter.priority = filters.priority;
    }

    const now = new Date();
    const result = await Notification.updateMany(queryFilter, {
        $set: {
            isRead: true,
            readAt: now,
        },
    });

    const unreadCount = await Notification.countDocuments({
        recipientId: userId,
        orgId: { $in: orgIds },
        isRead: false,
    });

    const io = deps.io ?? getSocketServer();
    if (io) {
        await emitToUserRoom({
            userId,
            event: 'notification:read',
            payload: {
                all: true,
                readAt: now,
            },
            io,
        }).catch(() => {});
        await emitToUserRoom({
            userId,
            event: 'notification:unread-count',
            payload: { unreadCount },
            io,
        }).catch(() => {});
    }

    return {
        modifiedCount: result.modifiedCount || 0,
        unreadCount,
    };
};

export const deliverPersistedNotification = async (
    notificationId,
    {
        io = getSocketServer(),
        attemptNumber = 1,
        maxAttempts = 3,
        emitter = emitToUserRoom,
    } = {}
) => {
    if (!mongoose.isValidObjectId(notificationId)) {
        throw new NotificationError('Invalid notification ID', 400);
    }

    const notification = await Notification.findById(notificationId);
    if (!notification) {
        return {
            status: 'skipped',
            reason: 'Notification not found',
        };
    }

    if (!NOTIFICATION_DELIVERY_STATUSES.includes(notification.deliveryStatus)) {
        return { status: 'skipped', reason: 'Unknown delivery status' };
    }

    // Idempotent guard: already emitted/delivered on an earlier job execution
    if (notification.deliveryStatus === 'delivered' && notification.emittedAt) {
        return {
            status: 'already_delivered',
            notificationId: notification._id.toString(),
        };
    }

    const recipient = await User.findById(notification.recipientId)
        .select('_id orgIds')
        .lean();

    const belongsToOrg =
        recipient &&
        (recipient.orgIds || []).some(
            (id) => id.toString() === notification.orgId.toString()
        );

    if (!belongsToOrg) {
        await Notification.updateOne(
            { _id: notification._id },
            {
                $set: {
                    deliveryStatus: 'failed',
                    failureReason:
                        'Recipient missing or no longer belongs to organization',
                },
                $inc: { deliveryAttempts: 1 },
            }
        );
        return {
            status: 'failed_permanent',
            notificationId: notification._id.toString(),
            reason: 'Recipient unauthorized',
        };
    }

    try {
        const formatted = formatNotification(notification);
        const emitResult = await emitter({
            userId: notification.recipientId,
            event: 'notification:new',
            payload: formatted,
            io,
        });

        const now = new Date();

        if (!emitResult.emitted) {
            // Recipient is offline or no Socket.IO server attached here;
            // keep persisted as 'pending' so user fetches it on reconnect without retrying endlessly.
            await Notification.updateOne(
                { _id: notification._id },
                {
                    $set: {
                        deliveryStatus: 'pending',
                        failureReason: null,
                    },
                    $inc: { deliveryAttempts: 1 },
                }
            );

            return {
                status: 'offline_persisted',
                notificationId: notification._id.toString(),
                connectedSockets: 0,
            };
        }

        const unreadCount = await Notification.countDocuments({
            recipientId: notification.recipientId,
            orgId: notification.orgId,
            isRead: false,
        });

        await emitter({
            userId: notification.recipientId,
            event: 'notification:unread-count',
            payload: { unreadCount },
            io,
        }).catch(() => {});

        await Notification.updateOne(
            { _id: notification._id },
            {
                $set: {
                    deliveryStatus: 'delivered',
                    emittedAt: now,
                    deliveredAt: now,
                    failureReason: null,
                },
                $inc: { deliveryAttempts: 1 },
            }
        );

        return {
            status: 'delivered',
            notificationId: notification._id.toString(),
            connectedSockets: emitResult.connectedSockets,
        };
    } catch (error) {
        const safeReason = sanitizeFailureReason(error?.message);
        const isFinalAttempt = attemptNumber >= maxAttempts;

        await Notification.updateOne(
            { _id: notification._id },
            {
                $set: {
                    deliveryStatus: isFinalAttempt ? 'failed' : 'pending',
                    failureReason: safeReason,
                },
                $inc: { deliveryAttempts: 1 },
            }
        ).catch(() => {});

        throw error;
    }
};
