import mongoose from 'mongoose';

export const INCIDENT_NOTIFICATION_TYPES = [
    'INCIDENT_CREATED',
    'INCIDENT_REQUIRES_REVIEW',
    'INCIDENT_APPROVED',
    'INCIDENT_REJECTED',
    'INCIDENT_UPDATED',
    'INCIDENT_URGENCY_ESCALATED',
    'INCIDENT_RESOLVED',
    'INCIDENT_CLOSED',
];

export const ASSIGNMENT_NOTIFICATION_TYPES = [
    'ASSIGNMENT_CREATED',
    'ASSIGNMENT_OFFERED',
    'ASSIGNMENT_ACCEPTED',
    'ASSIGNMENT_REJECTED',
    'ASSIGNMENT_CANCELLED',
    'ASSIGNMENT_STATUS_CHANGED',
    'ASSIGNMENT_COMPLETED',
];

export const VOLUNTEER_NOTIFICATION_TYPES = [
    'VOLUNTEER_ASSIGNED',
    'VOLUNTEER_AVAILABILITY_CHANGED',
];

export const SYSTEM_NOTIFICATION_TYPES = [
    'SYSTEM_ALERT',
    'PROCESSING_FAILED',
];

export const RESOURCE_FULFILLMENT_NOTIFICATION_TYPES = [
    'RESOURCE_FULFILLMENT_REPORTED',
    'RESOURCE_FULFILLMENT_VERIFIED',
    'RESOURCE_FULFILLMENT_REJECTED',
    'RESOURCE_FULFILLMENT_CANCELLED',
];

export const NOTIFICATION_TYPES = [
    ...INCIDENT_NOTIFICATION_TYPES,
    ...ASSIGNMENT_NOTIFICATION_TYPES,
    ...VOLUNTEER_NOTIFICATION_TYPES,
    ...SYSTEM_NOTIFICATION_TYPES,
    ...RESOURCE_FULFILLMENT_NOTIFICATION_TYPES,
];

export const NOTIFICATION_ENTITY_TYPES = [
    'Incident',
    'Assignment',
    'Volunteer',
    'Resource',
    'Organization',
    'Message',
    'System',
];

export const NOTIFICATION_PRIORITIES = ['low', 'normal', 'high', 'critical'];

export const NOTIFICATION_DELIVERY_STATUSES = [
    'pending',
    'delivered',
    'failed',
];

const notificationSchema = new mongoose.Schema(
    {
        orgId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Organization',
            required: true,
        },
        recipientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        actorId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        type: {
            type: String,
            enum: NOTIFICATION_TYPES,
            required: true,
        },
        title: {
            type: String,
            required: true,
            trim: true,
            maxlength: 200,
        },
        message: {
            type: String,
            required: true,
            trim: true,
            maxlength: 1000,
        },
        entityType: {
            type: String,
            enum: NOTIFICATION_ENTITY_TYPES,
            required: true,
        },
        entityId: {
            type: mongoose.Schema.Types.ObjectId,
            default: null,
        },
        priority: {
            type: String,
            enum: NOTIFICATION_PRIORITIES,
            default: 'normal',
            required: true,
        },
        isRead: {
            type: Boolean,
            default: false,
            required: true,
        },
        readAt: {
            type: Date,
            default: null,
        },
        deliveryStatus: {
            type: String,
            enum: NOTIFICATION_DELIVERY_STATUSES,
            default: 'pending',
            required: true,
        },
        emittedAt: {
            type: Date,
            default: null,
        },
        deliveredAt: {
            type: Date,
            default: null,
        },
        acknowledgedAt: {
            type: Date,
            default: null,
        },
        deliveryAttempts: {
            type: Number,
            min: 0,
            default: 0,
        },
        failureReason: {
            type: String,
            default: null,
            trim: true,
            maxlength: 500,
        },
        idempotencyKey: {
            type: String,
            default: null,
            trim: true,
            maxlength: 200,
        },
        metadata: {
            type: mongoose.Schema.Types.Mixed,
            default: {},
        },
    },
    { timestamps: true }
);

notificationSchema.index({ recipientId: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, orgId: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, type: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, priority: 1, createdAt: -1 });
notificationSchema.index({ orgId: 1, entityType: 1, entityId: 1, createdAt: -1 });
notificationSchema.index(
    { recipientId: 1, idempotencyKey: 1 },
    {
        unique: true,
        partialFilterExpression: {
            idempotencyKey: { $type: 'string' },
        },
    }
);

export default mongoose.model('Notification', notificationSchema);
