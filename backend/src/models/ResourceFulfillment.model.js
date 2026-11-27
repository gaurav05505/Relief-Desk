import mongoose from 'mongoose';

export const FULFILLMENT_SOURCE_TYPES = [
    'volunteer',
    'organization',
    'external_donor',
    'coordinator',
];

export const FULFILLMENT_STATUSES = [
    'pending',
    'verified',
    'rejected',
    'cancelled',
];

export const COMMON_FULFILLMENT_RESOURCE_TYPES = [
    'water',
    'food',
    'medicine',
    'medical',
    'rescue',
    'rescue_boat',
    'boat',
    'vehicle',
    'shelter',
    'clothing',
    'fire_suppression',
];

const resourceFulfillmentSchema = new mongoose.Schema(
    {
        orgId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Organization',
            required: true,
        },
        incidentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Incident',
            required: true,
        },
        resourceType: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
            maxlength: 60,
        },
        quantity: {
            type: Number,
            required: true,
            validate: {
                validator: (v) =>
                    typeof v === 'number' && Number.isFinite(v) && v > 0,
                message: 'quantity must be a positive number greater than 0',
            },
        },
        unit: {
            type: String,
            required: true,
            trim: true,
            default: 'units',
            maxlength: 30,
        },
        fulfilledBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        assignmentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Assignment',
            default: null,
        },
        sourceType: {
            type: String,
            enum: FULFILLMENT_SOURCE_TYPES,
            required: true,
            default: 'volunteer',
        },
        status: {
            type: String,
            enum: FULFILLMENT_STATUSES,
            required: true,
            default: 'pending',
        },
        notes: {
            type: String,
            default: null,
            trim: true,
            maxlength: 1000,
        },
        verifiedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        verifiedAt: {
            type: Date,
            default: null,
        },
        rejectedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        rejectedAt: {
            type: Date,
            default: null,
        },
        rejectionReason: {
            type: String,
            default: null,
            trim: true,
            maxlength: 1000,
        },
        cancelledBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        cancelledAt: {
            type: Date,
            default: null,
        },
        cancellationReason: {
            type: String,
            default: null,
            trim: true,
            maxlength: 1000,
        },
        idempotencyKey: {
            type: String,
            default: null,
            trim: true,
            maxlength: 200,
        },
    },
    { timestamps: true }
);

resourceFulfillmentSchema.index({
    orgId: 1,
    incidentId: 1,
    status: 1,
    createdAt: -1,
});
resourceFulfillmentSchema.index({
    orgId: 1,
    incidentId: 1,
    resourceType: 1,
    status: 1,
});
resourceFulfillmentSchema.index({
    orgId: 1,
    fulfilledBy: 1,
    createdAt: -1,
});
resourceFulfillmentSchema.index({ assignmentId: 1, status: 1 });
resourceFulfillmentSchema.index(
    { orgId: 1, incidentId: 1, fulfilledBy: 1, idempotencyKey: 1 },
    {
        unique: true,
        partialFilterExpression: {
            idempotencyKey: { $type: 'string' },
        },
    }
);

export default mongoose.model(
    'ResourceFulfillment',
    resourceFulfillmentSchema
);
