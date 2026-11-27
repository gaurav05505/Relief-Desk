import mongoose from 'mongoose';

export const AUDIT_ACTOR_ROLES = ['admin', 'coordinator', 'volunteer', 'system'];
export const AUDIT_ACTOR_TYPES = ['user', 'system'];
export const AUDIT_SOURCES = ['api', 'worker', 'system'];

export const AUDIT_ENTITY_TYPES = [
    'incident',
    'assignment',
    'volunteer',
    'volunteer_invite',
    'resource_fulfillment',
    'organization',
    'message',
    'authentication',
    'system',
];

export const AUDIT_ACTIONS = {
    // Authentication
    USER_REGISTERED: 'USER_REGISTERED',
    USER_LOGIN: 'USER_LOGIN',
    USER_LOGIN_FAILED: 'USER_LOGIN_FAILED',
    VOLUNTEER_REGISTERED: 'VOLUNTEER_REGISTERED',

    // Incident Management
    INCIDENT_CREATED: 'INCIDENT_CREATED',
    INCIDENT_UPDATED: 'INCIDENT_UPDATED',
    INCIDENT_APPROVED: 'INCIDENT_APPROVED',
    INCIDENT_REJECTED: 'INCIDENT_REJECTED',
    INCIDENT_MARKED_NEEDS_INFO: 'INCIDENT_MARKED_NEEDS_INFO',
    INCIDENT_DUPLICATE_CONFIRMED: 'INCIDENT_DUPLICATE_CONFIRMED',
    INCIDENT_MARKED_SEPARATE: 'INCIDENT_MARKED_SEPARATE',
    INCIDENT_STATUS_CHANGED: 'INCIDENT_STATUS_CHANGED',
    INCIDENT_CLOSED: 'INCIDENT_CLOSED',

    // Assignment Management
    ASSIGNMENT_CREATED: 'ASSIGNMENT_CREATED',
    ASSIGNMENT_ACCEPTED: 'ASSIGNMENT_ACCEPTED',
    ASSIGNMENT_REJECTED: 'ASSIGNMENT_REJECTED',
    ASSIGNMENT_STARTED: 'ASSIGNMENT_STARTED',
    ASSIGNMENT_COMPLETED: 'ASSIGNMENT_COMPLETED',
    ASSIGNMENT_CANCELLED: 'ASSIGNMENT_CANCELLED',

    // Volunteer Management
    VOLUNTEER_INVITE_CREATED: 'VOLUNTEER_INVITE_CREATED',
    VOLUNTEER_INVITE_USED: 'VOLUNTEER_INVITE_USED',
    VOLUNTEER_INVITE_REVOKED: 'VOLUNTEER_INVITE_REVOKED',
    VOLUNTEER_PROFILE_UPDATED: 'VOLUNTEER_PROFILE_UPDATED',
    VOLUNTEER_AVAILABILITY_UPDATED: 'VOLUNTEER_AVAILABILITY_UPDATED',
    VOLUNTEER_CAPACITY_VERIFIED: 'VOLUNTEER_CAPACITY_VERIFIED',

    // Resource Fulfillment
    RESOURCE_FULFILLMENT_REPORTED: 'RESOURCE_FULFILLMENT_REPORTED',
    RESOURCE_FULFILLMENT_VERIFIED: 'RESOURCE_FULFILLMENT_VERIFIED',
    RESOURCE_FULFILLMENT_REJECTED: 'RESOURCE_FULFILLMENT_REJECTED',
    RESOURCE_FULFILLMENT_CANCELLED: 'RESOURCE_FULFILLMENT_CANCELLED',

    // AI & Emergency Processing
    EMERGENCY_MESSAGE_RECEIVED: 'EMERGENCY_MESSAGE_RECEIVED',
    EMERGENCY_MESSAGE_PROCESSED: 'EMERGENCY_MESSAGE_PROCESSED',
    EMERGENCY_MESSAGE_FAILED: 'EMERGENCY_MESSAGE_FAILED',
    INCIDENT_CREATED_BY_AI: 'INCIDENT_CREATED_BY_AI',
    POSSIBLE_DUPLICATE_DETECTED: 'POSSIBLE_DUPLICATE_DETECTED',
    INCIDENT_LOCATION_REQUIRES_REVIEW: 'INCIDENT_LOCATION_REQUIRES_REVIEW',
};

export const AUDIT_ACTION_VALUES = Object.values(AUDIT_ACTIONS);

const changesSchema = new mongoose.Schema(
    {
        before: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        after: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
    },
    { _id: false }
);

const auditLogSchema = new mongoose.Schema(
    {
        orgId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Organization',
            default: null,
        },
        actorId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        actorRole: {
            type: String,
            enum: AUDIT_ACTOR_ROLES,
            required: true,
        },
        actorType: {
            type: String,
            enum: AUDIT_ACTOR_TYPES,
            required: true,
        },
        action: {
            type: String,
            enum: AUDIT_ACTION_VALUES,
            required: true,
        },
        entityType: {
            type: String,
            enum: AUDIT_ENTITY_TYPES,
            required: true,
        },
        entityId: {
            type: mongoose.Schema.Types.ObjectId,
            default: null,
        },
        description: {
            type: String,
            required: true,
            trim: true,
            maxlength: 1000,
        },
        changes: {
            type: changesSchema,
            default: () => ({ before: null, after: null }),
        },
        requestId: {
            type: String,
            default: null,
            trim: true,
            maxlength: 128,
        },
        source: {
            type: String,
            enum: AUDIT_SOURCES,
            required: true,
            default: 'api',
        },
        ipAddress: {
            type: String,
            default: null,
            trim: true,
            maxlength: 128,
        },
        userAgent: {
            type: String,
            default: null,
            trim: true,
            maxlength: 500,
        },
        metadata: {
            type: mongoose.Schema.Types.Mixed,
            default: {},
        },
    },
    {
        timestamps: { createdAt: true, updatedAt: false },
    }
);

// Enforce append-only semantics at the Mongoose model level
auditLogSchema.pre('save', function blockExistingSave() {
    if (!this.isNew) {
        throw new Error(
            'AuditLog records are append-only and cannot be modified'
        );
    }
});

const IMMUTABLE_MUTATION_HOOKS = [
    'updateOne',
    'updateMany',
    'findOneAndUpdate',
    'findByIdAndUpdate',
    'replaceOne',
    'findOneAndReplace',
    'deleteOne',
    'deleteMany',
    'findOneAndDelete',
    'findByIdAndDelete',
];

for (const hook of IMMUTABLE_MUTATION_HOOKS) {
    auditLogSchema.pre(hook, function blockAuditMutation() {
        throw new Error(
            'AuditLog records are append-only and cannot be modified or deleted'
        );
    });
}

auditLogSchema.index({ orgId: 1, createdAt: -1 });
auditLogSchema.index({ orgId: 1, entityType: 1, entityId: 1, createdAt: -1 });
auditLogSchema.index({ orgId: 1, actorId: 1, createdAt: -1 });
auditLogSchema.index({ orgId: 1, action: 1, createdAt: -1 });

export default mongoose.model('AuditLog', auditLogSchema);
