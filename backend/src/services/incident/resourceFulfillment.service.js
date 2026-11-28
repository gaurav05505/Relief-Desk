import crypto from 'crypto';
import mongoose from 'mongoose';
import redisConnection from '../../config/redis.config.js';
import Assignment from '../../models/Assignment.model.js';
import Incident from '../../models/Incident.model.js';
import ResourceFulfillment from '../../models/ResourceFulfillment.model.js';
import Volunteer from '../../models/Volunteer.model.js';
import { notifyResourceFulfillmentEvent } from '../notification/notificationDispatch.service.js';
import { AUDIT_ACTIONS } from '../../models/AuditLog.model.js';
import { createAuditLog } from '../audit/auditLog.service.js';
import { emitVictimIncidentUpdate } from '../../realtime/victimUpdates.js';
import { normalizeResourceName } from './resourceGap.service.js';
import {
    estimateVolunteerRequirements,
    findEligibleOrgVolunteers,
} from './volunteerEstimation.service.js';

export class FulfillmentError extends Error {
    constructor(message, statusCode = 400) {
        super(message);
        this.name = 'FulfillmentError';
        this.statusCode = statusCode;
    }
}

const TERMINAL_INCIDENT_STATUSES = new Set(['closed', 'rejected']);
const COORDINATOR_ROLES = new Set(['admin', 'coordinator']);

const withIncidentFulfillmentLock = async (
    incidentId,
    fn,
    lockClient = redisConnection
) => {
    if (!lockClient || lockClient.status !== 'ready') {
        return fn();
    }

    const lockKey = `lock:incident-fulfillment:${incidentId.toString()}`;
    const lockToken = crypto.randomBytes(16).toString('hex');
    const ttlMs = 15000;
    const maxWaitMs = 10000;
    const deadline = Date.now() + maxWaitMs;
    let acquired = false;

    while (Date.now() < deadline) {
        const res = await lockClient.set(lockKey, lockToken, 'PX', ttlMs, 'NX');
        if (res === 'OK') {
            acquired = true;
            break;
        }
        await new Promise((r) => setTimeout(r, 50));
    }

    try {
        return await fn();
    } finally {
        if (acquired) {
            const releaseScript =
                "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
            await lockClient.eval(releaseScript, 1, lockKey, lockToken).catch(() => {});
        }
    }
};

const assertAuthorizedOrgIds = (user) => {
    if (!user?._id || !mongoose.isValidObjectId(user._id)) {
        throw new FulfillmentError('Authentication required', 401);
    }

    const rawOrgIds = Array.isArray(user.orgIds) ? user.orgIds : [];
    const orgIds = rawOrgIds
        .filter((id) => mongoose.isValidObjectId(id))
        .map((id) => new mongoose.Types.ObjectId(id.toString()));

    if (orgIds.length === 0) {
        throw new FulfillmentError(
            'Forbidden: user is not associated with any organization',
            403
        );
    }

    return orgIds;
};

const hasOrgAccess = (orgIds, targetOrgId) =>
    orgIds.some((id) => id.toString() === targetOrgId.toString());

const findAuthorizedIncident = async ({ incidentId, orgIds }) => {
    if (!mongoose.isValidObjectId(incidentId)) {
        throw new FulfillmentError('Invalid incident ID', 400);
    }

    const incident = await Incident.findById(incidentId);
    if (!incident) {
        throw new FulfillmentError('Incident not found', 404);
    }

    if (!hasOrgAccess(orgIds, incident.orgId)) {
        throw new FulfillmentError(
            'Forbidden: incident does not belong to your organization',
            403
        );
    }

    return incident;
};

const formatFulfillment = (doc) => {
    const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
    return {
        _id: obj._id,
        orgId: obj.orgId,
        incidentId: obj.incidentId,
        resourceType: obj.resourceType,
        quantity: obj.quantity,
        unit: obj.unit,
        fulfilledBy: obj.fulfilledBy,
        assignmentId: obj.assignmentId || null,
        sourceType: obj.sourceType,
        status: obj.status,
        notes: obj.notes || null,
        verifiedBy: obj.verifiedBy || null,
        verifiedAt: obj.verifiedAt || null,
        rejectedBy: obj.rejectedBy || null,
        rejectedAt: obj.rejectedAt || null,
        rejectionReason: obj.rejectionReason || null,
        cancelledBy: obj.cancelledBy || null,
        cancelledAt: obj.cancelledAt || null,
        cancellationReason: obj.cancellationReason || null,
        createdAt: obj.createdAt,
        updatedAt: obj.updatedAt,
    };
};

const populateFulfillmentQuery = (query) =>
    query
        .populate('fulfilledBy', 'name email role')
        .populate('verifiedBy', 'name email role')
        .populate('rejectedBy', 'name email role')
        .populate('cancelledBy', 'name email role')
        .populate('assignmentId', 'status volunteerId assignedAt');

const applyVerifiedFulfillmentToIncident = async ({
    incidentId,
    orgId,
    resourceType,
    quantity,
    unit,
}) => {
    let incUpdated = await Incident.findOneAndUpdate(
        {
            _id: incidentId,
            orgId,
            'fulfilledResources.resource': resourceType,
        },
        {
            $inc: { 'fulfilledResources.$.quantity': quantity },
        },
        { returnDocument: 'after' }
    );

    if (!incUpdated) {
        incUpdated = await Incident.findOneAndUpdate(
            {
                _id: incidentId,
                orgId,
                'fulfilledResources.resource': { $ne: resourceType },
            },
            {
                $push: {
                    fulfilledResources: {
                        resource: resourceType,
                        quantity,
                        unit: unit || 'units',
                    },
                },
            },
            { returnDocument: 'after' }
        );
    }

    if (!incUpdated) {
        incUpdated = await Incident.findOneAndUpdate(
            {
                _id: incidentId,
                orgId,
                'fulfilledResources.resource': resourceType,
            },
            {
                $inc: { 'fulfilledResources.$.quantity': quantity },
            },
            { returnDocument: 'after' }
        );
    }

    if (!incUpdated) {
        throw new FulfillmentError(
            'Incident not found while updating verified fulfillment',
            404
        );
    }

    const eligibleVolunteers = await findEligibleOrgVolunteers({
        orgId: incUpdated.orgId,
        coordinates: incUpdated.location?.coordinates || null,
        declinedVolunteerIds: incUpdated.declinedVolunteerIds || [],
    });

    const estimation = estimateVolunteerRequirements({
        incident: incUpdated,
        availableVolunteers: eligibleVolunteers,
        declinedVolunteerIds: incUpdated.declinedVolunteerIds || [],
    });

    incUpdated.requiredResources = estimation.requiredResources;
    incUpdated.requiredEquipment = estimation.requiredEquipment;
    incUpdated.requiredSkills = estimation.requiredSkills;
    incUpdated.resourceShortages = estimation.resourceShortages;
    incUpdated.volunteerRequirement = estimation.volunteerRequirement;
    incUpdated.suggestedVolunteers = estimation.suggestedVolunteers;
    incUpdated.suggestedVolunteerId = estimation.suggestedVolunteerId;
    if (incUpdated.status !== 'active') {
        incUpdated.status = estimation.status;
    }

    await incUpdated.save();
    return incUpdated;
};

export const createResourceFulfillment = async ({
    incidentId,
    user,
    payload,
    headerIdempotencyKey = null,
    requestContext = {},
}) => {
    const orgIds = assertAuthorizedOrgIds(user);
    const incident = await findAuthorizedIncident({ incidentId, orgIds });

    if (TERMINAL_INCIDENT_STATUSES.has(incident.status)) {
        throw new FulfillmentError(
            `Cannot report resource fulfillment for incident with status '${incident.status}'`,
            409
        );
    }

    const normalizedResource = normalizeResourceName(payload.resourceType);
    if (!normalizedResource) {
        throw new FulfillmentError('Invalid resource type', 400);
    }

    const isCoordinator = COORDINATOR_ROLES.has(user.role);
    let volunteer = null;
    let sourceType = payload.sourceType;

    if (!isCoordinator) {
        if (sourceType && sourceType !== 'volunteer') {
            throw new FulfillmentError(
                'Forbidden: volunteers can only report deliveries with sourceType "volunteer"',
                403
            );
        }
        sourceType = 'volunteer';

        volunteer = await Volunteer.findOne({
            userId: user._id,
            orgId: incident.orgId,
        })
            .select('_id orgId')
            .lean();

        if (!volunteer) {
            throw new FulfillmentError(
                'Forbidden: volunteer profile not found for this organization',
                403
            );
        }
    } else {
        sourceType = sourceType || 'coordinator';
    }

    if (payload.assignmentId) {
        const assignment = await Assignment.findById(payload.assignmentId)
            .select('_id orgId incidentId volunteerId status')
            .lean();

        if (!assignment) {
            throw new FulfillmentError('Assignment not found', 404);
        }

        if (assignment.orgId.toString() !== incident.orgId.toString()) {
            throw new FulfillmentError(
                'Forbidden: assignment does not belong to your organization',
                403
            );
        }

        if (assignment.incidentId.toString() !== incident._id.toString()) {
            throw new FulfillmentError(
                'Assignment does not belong to this incident',
                400
            );
        }

        if (
            assignment.status === 'rejected' ||
            assignment.status === 'cancelled'
        ) {
            throw new FulfillmentError(
                `Cannot report fulfillment for a '${assignment.status}' assignment`,
                409
            );
        }

        if (
            !isCoordinator &&
            assignment.volunteerId.toString() !== volunteer._id.toString()
        ) {
            throw new FulfillmentError(
                'Forbidden: you cannot report fulfillment for another volunteer assignment',
                403
            );
        }
    }

    const rawIdempotencyKey = payload.idempotencyKey || headerIdempotencyKey;
    const idempotencyKey =
        typeof rawIdempotencyKey === 'string' && rawIdempotencyKey.trim()
            ? rawIdempotencyKey.trim().slice(0, 200)
            : null;

    if (idempotencyKey) {
        const duplicate = await ResourceFulfillment.findOne({
            orgId: incident.orgId,
            incidentId: incident._id,
            fulfilledBy: user._id,
            idempotencyKey,
        })
            .select('_id')
            .lean();

        if (duplicate) {
            throw new FulfillmentError(
                'Duplicate fulfillment submission',
                409
            );
        }
    }

    let created;
    try {
        created = await ResourceFulfillment.create({
            orgId: incident.orgId,
            incidentId: incident._id,
            resourceType: normalizedResource,
            quantity: payload.quantity,
            unit: payload.unit || 'units',
            fulfilledBy: user._id,
            assignmentId: payload.assignmentId || null,
            sourceType,
            status: 'pending',
            notes: payload.notes || null,
            ...(idempotencyKey ? { idempotencyKey } : {}),
        });
    } catch (error) {
        if (error?.code === 11000) {
            throw new FulfillmentError(
                'Duplicate fulfillment submission',
                409
            );
        }
        throw error;
    }

    await notifyResourceFulfillmentEvent({
        fulfillment: created,
        incident,
        type: 'RESOURCE_FULFILLMENT_REPORTED',
        actorId: user._id,
        title: 'Resource delivery reported',
        message: `${created.quantity} ${created.unit} of ${created.resourceType} reported for ${incident.summary}.`,
        priority: incident.urgency === 'critical' ? 'high' : 'normal',
        notifyCoordinators: true,
        idempotencyKeyPrefix: `fulfillment:${created._id}:reported`,
    });

    await emitVictimIncidentUpdate({
        incidentId: incident._id,
        orgId: created.orgId,
        type: 'processing',
        stage: 'awaiting_fulfillment_verification',
        text: 'Awaiting fulfillment verification.',
        assignmentId: created.assignmentId || null,
    });

    await createAuditLog(
        {
            orgId: created.orgId,
            actorId: user._id,
            actorRole: user.role,
            actorType: 'user',
            action: AUDIT_ACTIONS.RESOURCE_FULFILLMENT_REPORTED,
            entityType: 'resource_fulfillment',
            entityId: created._id,
            description: `Reported ${created.quantity} ${created.unit} of ${created.resourceType} for incident ${incident._id}`,
            changes: {
                before: null,
                after: {
                    status: created.status,
                    incidentId: incident._id.toString(),
                    resourceType: created.resourceType,
                    quantity: created.quantity,
                    unit: created.unit,
                    sourceType: created.sourceType,
                },
            },
            requestContext,
        },
        { critical: true }
    );

    const populated = await populateFulfillmentQuery(
        ResourceFulfillment.findById(created._id)
    ).lean();

    return formatFulfillment(populated || created);
};

export const listResourceFulfillments = async ({
    incidentId,
    user,
    query,
}) => {
    const orgIds = assertAuthorizedOrgIds(user);
    const incident = await findAuthorizedIncident({ incidentId, orgIds });

    const filter = {
        orgId: incident.orgId,
        incidentId: incident._id,
    };

    if (!COORDINATOR_ROLES.has(user.role)) {
        filter.fulfilledBy = user._id;
    }

    if (query.status) {
        filter.status = query.status;
    }

    if (query.resourceType) {
        const normalized = normalizeResourceName(query.resourceType);
        if (!normalized) {
            throw new FulfillmentError('Invalid resourceType filter', 400);
        }
        filter.resourceType = normalized;
    }

    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;
    const sortDir = query.sortOrder === 'asc' ? 1 : -1;
    const sortField = query.sortBy || 'createdAt';

    const [total, items] = await Promise.all([
        ResourceFulfillment.countDocuments(filter),
        populateFulfillmentQuery(
            ResourceFulfillment.find(filter)
                .sort({ [sortField]: sortDir, _id: sortDir })
                .skip(skip)
                .limit(limit)
        ).lean(),
    ]);

    return {
        fulfillments: items.map(formatFulfillment),
        pagination: {
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
        },
    };
};

export const getResourceFulfillmentById = async ({
    incidentId,
    fulfillmentId,
    user,
}) => {
    const orgIds = assertAuthorizedOrgIds(user);
    const incident = await findAuthorizedIncident({ incidentId, orgIds });

    if (!mongoose.isValidObjectId(fulfillmentId)) {
        throw new FulfillmentError('Invalid fulfillment ID', 400);
    }

    const fulfillment = await populateFulfillmentQuery(
        ResourceFulfillment.findById(fulfillmentId)
    ).lean();

    if (!fulfillment) {
        throw new FulfillmentError('Resource fulfillment not found', 404);
    }

    if (
        fulfillment.orgId.toString() !== incident.orgId.toString() ||
        !hasOrgAccess(orgIds, fulfillment.orgId)
    ) {
        throw new FulfillmentError(
            'Forbidden: fulfillment does not belong to your organization',
            403
        );
    }

    if (fulfillment.incidentId.toString() !== incident._id.toString()) {
        throw new FulfillmentError(
            'Resource fulfillment not found for this incident',
            404
        );
    }

    const ownerId =
        fulfillment.fulfilledBy?._id?.toString() ||
        fulfillment.fulfilledBy?.toString();

    if (
        !COORDINATOR_ROLES.has(user.role) &&
        ownerId !== user._id.toString()
    ) {
        throw new FulfillmentError(
            'Forbidden: you do not have access to this fulfillment record',
            403
        );
    }

    return formatFulfillment(fulfillment);
};

export const verifyResourceFulfillment = async ({
    incidentId,
    fulfillmentId,
    user,
    requestContext = {},
}) => {
    const orgIds = assertAuthorizedOrgIds(user);
    if (!COORDINATOR_ROLES.has(user.role)) {
        throw new FulfillmentError(
            'Forbidden: insufficient permissions to verify fulfillment',
            403
        );
    }

    const incident = await findAuthorizedIncident({ incidentId, orgIds });

    if (!mongoose.isValidObjectId(fulfillmentId)) {
        throw new FulfillmentError('Invalid fulfillment ID', 400);
    }

    const existing = await ResourceFulfillment.findById(fulfillmentId).lean();
    if (!existing) {
        throw new FulfillmentError('Resource fulfillment not found', 404);
    }

    if (
        existing.orgId.toString() !== incident.orgId.toString() ||
        !hasOrgAccess(orgIds, existing.orgId)
    ) {
        throw new FulfillmentError(
            'Forbidden: fulfillment does not belong to your organization',
            403
        );
    }

    if (existing.incidentId.toString() !== incident._id.toString()) {
        throw new FulfillmentError(
            'Resource fulfillment not found for this incident',
            404
        );
    }

    if (existing.status !== 'pending') {
        throw new FulfillmentError(
            `Cannot verify fulfillment with status '${existing.status}'`,
            409
        );
    }

    const { claimed, updatedIncident } = await withIncidentFulfillmentLock(
        incident._id,
        async () => {
            const now = new Date();
            const claimedDoc = await ResourceFulfillment.findOneAndUpdate(
                {
                    _id: existing._id,
                    incidentId: incident._id,
                    orgId: incident.orgId,
                    status: 'pending',
                },
                {
                    $set: {
                        status: 'verified',
                        verifiedBy: user._id,
                        verifiedAt: now,
                    },
                },
                { returnDocument: 'after', runValidators: true }
            );

            if (!claimedDoc) {
                throw new FulfillmentError(
                    'Fulfillment state changed concurrently; cannot verify',
                    409
                );
            }

            try {
                const incDoc = await applyVerifiedFulfillmentToIncident({
                    incidentId: incident._id,
                    orgId: incident.orgId,
                    resourceType: claimedDoc.resourceType,
                    quantity: claimedDoc.quantity,
                    unit: claimedDoc.unit,
                });
                return { claimed: claimedDoc, updatedIncident: incDoc };
            } catch (error) {
                // Compensating rollback for standalone MongoDB
                await ResourceFulfillment.updateOne(
                    {
                        _id: claimedDoc._id,
                        status: 'verified',
                        verifiedBy: user._id,
                    },
                    {
                        $set: {
                            status: 'pending',
                            verifiedBy: null,
                            verifiedAt: null,
                        },
                    }
                ).catch((rbErr) => {
                    console.error(
                        `[Fulfillment] Failed rollback for ${claimedDoc._id}:`,
                        rbErr.message
                    );
                });
                throw error;
            }
        }
    );

    await notifyResourceFulfillmentEvent({
        fulfillment: claimed,
        incident: updatedIncident,
        type: 'RESOURCE_FULFILLMENT_VERIFIED',
        actorId: user._id,
        title: 'Resource delivery verified',
        message: `Your delivery of ${claimed.quantity} ${claimed.unit} of ${claimed.resourceType} was verified.`,
        priority: 'normal',
        notifySubmitter: true,
        idempotencyKeyPrefix: `fulfillment:${claimed._id}:verified`,
    });

    await emitVictimIncidentUpdate({
        incidentId: incident._id,
        orgId: claimed.orgId,
        type: 'resolved',
        stage: 'fulfillment_verified',
        text: 'Fulfillment verified by Coordinator.',
        assignmentId: claimed.assignmentId || null,
        etaMinutes: 0,
    });

    await createAuditLog(
        {
            orgId: claimed.orgId,
            actorId: user._id,
            actorRole: user.role,
            actorType: 'user',
            action: AUDIT_ACTIONS.RESOURCE_FULFILLMENT_VERIFIED,
            entityType: 'resource_fulfillment',
            entityId: claimed._id,
            description: `Verified ${claimed.quantity} ${claimed.unit} of ${claimed.resourceType} for incident ${incident._id}`,
            changes: {
                before: { status: 'pending' },
                after: {
                    status: 'verified',
                    incidentId: incident._id.toString(),
                    resourceType: claimed.resourceType,
                    quantity: claimed.quantity,
                    unit: claimed.unit,
                },
            },
            requestContext,
        },
        { critical: true }
    );

    const populated = await populateFulfillmentQuery(
        ResourceFulfillment.findById(claimed._id)
    ).lean();

    return {
        fulfillment: formatFulfillment(populated || claimed),
        incidentResources: {
            requiredResources: updatedIncident.requiredResources || [],
            fulfilledResources: updatedIncident.fulfilledResources || [],
            resourceShortages: updatedIncident.resourceShortages || [],
            volunteerRequirement: updatedIncident.volunteerRequirement,
            status: updatedIncident.status,
        },
    };
};

export const rejectResourceFulfillment = async ({
    incidentId,
    fulfillmentId,
    user,
    payload,
    requestContext = {},
}) => {
    const orgIds = assertAuthorizedOrgIds(user);
    if (!COORDINATOR_ROLES.has(user.role)) {
        throw new FulfillmentError(
            'Forbidden: insufficient permissions to reject fulfillment',
            403
        );
    }

    const incident = await findAuthorizedIncident({ incidentId, orgIds });

    if (!mongoose.isValidObjectId(fulfillmentId)) {
        throw new FulfillmentError('Invalid fulfillment ID', 400);
    }

    const existing = await ResourceFulfillment.findById(fulfillmentId).lean();
    if (!existing) {
        throw new FulfillmentError('Resource fulfillment not found', 404);
    }

    if (
        existing.orgId.toString() !== incident.orgId.toString() ||
        !hasOrgAccess(orgIds, existing.orgId)
    ) {
        throw new FulfillmentError(
            'Forbidden: fulfillment does not belong to your organization',
            403
        );
    }

    if (existing.incidentId.toString() !== incident._id.toString()) {
        throw new FulfillmentError(
            'Resource fulfillment not found for this incident',
            404
        );
    }

    if (existing.status !== 'pending') {
        throw new FulfillmentError(
            `Cannot reject fulfillment with status '${existing.status}'`,
            409
        );
    }

    const updated = await ResourceFulfillment.findOneAndUpdate(
        {
            _id: existing._id,
            incidentId: incident._id,
            orgId: incident.orgId,
            status: 'pending',
        },
        {
            $set: {
                status: 'rejected',
                rejectedBy: user._id,
                rejectedAt: new Date(),
                rejectionReason: payload.rejectionReason,
            },
        },
        { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
        throw new FulfillmentError(
            'Fulfillment state changed concurrently; cannot reject',
            409
        );
    }

    await notifyResourceFulfillmentEvent({
        fulfillment: updated,
        incident,
        type: 'RESOURCE_FULFILLMENT_REJECTED',
        actorId: user._id,
        title: 'Resource delivery rejected',
        message: `Your delivery of ${updated.quantity} ${updated.unit} of ${updated.resourceType} was rejected.`,
        priority: 'high',
        notifySubmitter: true,
        metadata: {
            rejectionReason: updated.rejectionReason,
        },
        idempotencyKeyPrefix: `fulfillment:${updated._id}:rejected`,
    });

    await createAuditLog(
        {
            orgId: updated.orgId,
            actorId: user._id,
            actorRole: user.role,
            actorType: 'user',
            action: AUDIT_ACTIONS.RESOURCE_FULFILLMENT_REJECTED,
            entityType: 'resource_fulfillment',
            entityId: updated._id,
            description: `Rejected ${updated.quantity} ${updated.unit} of ${updated.resourceType} for incident ${incident._id}`,
            changes: {
                before: { status: 'pending' },
                after: {
                    status: 'rejected',
                    incidentId: incident._id.toString(),
                    resourceType: updated.resourceType,
                    quantity: updated.quantity,
                    rejectionReason: updated.rejectionReason,
                },
            },
            requestContext,
        },
        { critical: true }
    );

    const populated = await populateFulfillmentQuery(
        ResourceFulfillment.findById(updated._id)
    ).lean();

    return formatFulfillment(populated || updated);
};

export const cancelResourceFulfillment = async ({
    incidentId,
    fulfillmentId,
    user,
    payload = {},
    requestContext = {},
}) => {
    const orgIds = assertAuthorizedOrgIds(user);
    const incident = await findAuthorizedIncident({ incidentId, orgIds });

    if (!mongoose.isValidObjectId(fulfillmentId)) {
        throw new FulfillmentError('Invalid fulfillment ID', 400);
    }

    const existing = await ResourceFulfillment.findById(fulfillmentId).lean();
    if (!existing) {
        throw new FulfillmentError('Resource fulfillment not found', 404);
    }

    if (
        existing.orgId.toString() !== incident.orgId.toString() ||
        !hasOrgAccess(orgIds, existing.orgId)
    ) {
        throw new FulfillmentError(
            'Forbidden: fulfillment does not belong to your organization',
            403
        );
    }

    if (existing.incidentId.toString() !== incident._id.toString()) {
        throw new FulfillmentError(
            'Resource fulfillment not found for this incident',
            404
        );
    }

    const isCoordinator = COORDINATOR_ROLES.has(user.role);
    if (
        !isCoordinator &&
        existing.fulfilledBy.toString() !== user._id.toString()
    ) {
        throw new FulfillmentError(
            'Forbidden: you can only cancel your own fulfillment submissions',
            403
        );
    }

    if (existing.status === 'verified') {
        throw new FulfillmentError(
            'Cannot cancel an already verified fulfillment without an explicit reversal workflow',
            409
        );
    }

    if (existing.status !== 'pending') {
        throw new FulfillmentError(
            `Cannot cancel fulfillment with status '${existing.status}'`,
            409
        );
    }

    const updated = await ResourceFulfillment.findOneAndUpdate(
        {
            _id: existing._id,
            incidentId: incident._id,
            orgId: incident.orgId,
            status: 'pending',
        },
        {
            $set: {
                status: 'cancelled',
                cancelledBy: user._id,
                cancelledAt: new Date(),
                cancellationReason: payload.cancellationReason || null,
            },
        },
        { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
        throw new FulfillmentError(
            'Fulfillment state changed concurrently; cannot cancel',
            409
        );
    }

    await notifyResourceFulfillmentEvent({
        fulfillment: updated,
        incident,
        type: 'RESOURCE_FULFILLMENT_CANCELLED',
        actorId: user._id,
        title: 'Resource delivery cancelled',
        message: `Pending delivery of ${updated.quantity} ${updated.unit} of ${updated.resourceType} was cancelled.`,
        priority: 'normal',
        notifyCoordinators: true,
        notifySubmitter: updated.fulfilledBy.toString() !== user._id.toString(),
        metadata: updated.cancellationReason
            ? { cancellationReason: updated.cancellationReason }
            : {},
        idempotencyKeyPrefix: `fulfillment:${updated._id}:cancelled`,
    });

    await createAuditLog(
        {
            orgId: updated.orgId,
            actorId: user._id,
            actorRole: user.role,
            actorType: 'user',
            action: AUDIT_ACTIONS.RESOURCE_FULFILLMENT_CANCELLED,
            entityType: 'resource_fulfillment',
            entityId: updated._id,
            description: `Cancelled pending ${updated.quantity} ${updated.unit} of ${updated.resourceType} for incident ${incident._id}`,
            changes: {
                before: { status: 'pending' },
                after: {
                    status: 'cancelled',
                    incidentId: incident._id.toString(),
                    resourceType: updated.resourceType,
                    quantity: updated.quantity,
                    cancellationReason: updated.cancellationReason,
                },
            },
            requestContext,
        },
        { critical: true }
    );

    const populated = await populateFulfillmentQuery(
        ResourceFulfillment.findById(updated._id)
    ).lean();

    return formatFulfillment(populated || updated);
};

export const buildIncidentFulfillmentSummary = async ({
    incident,
    orgId,
}) => {
    const records = await ResourceFulfillment.find({
        orgId,
        incidentId: incident._id,
    })
        .populate('fulfilledBy', 'name email role')
        .populate('verifiedBy', 'name email role')
        .sort({ createdAt: -1 })
        .lean();

    const byStatus = {
        pending: 0,
        verified: 0,
        rejected: 0,
        cancelled: 0,
    };

    const pendingByResource = new Map();

    for (const rec of records) {
        if (rec.status in byStatus) {
            byStatus[rec.status] += 1;
        }
        if (rec.status === 'pending') {
            const existing = pendingByResource.get(rec.resourceType) || {
                resource: rec.resourceType,
                quantity: 0,
                unit: rec.unit || 'units',
                count: 0,
            };
            existing.quantity += rec.quantity;
            existing.count += 1;
            pendingByResource.set(rec.resourceType, existing);
        }
    }

    const byResource = {};
    for (const req of incident.requiredResources || []) {
        const resName = normalizeResourceName(req.resource) || req.resource;
        byResource[resName] = {
            required: req.quantity || 0,
            verifiedFulfilled: 0,
            pendingReported: 0,
            remaining: req.quantity || 0,
            unit: req.unit || 'units',
        };
    }

    for (const item of incident.fulfilledResources || []) {
        const resName = normalizeResourceName(item.resource) || item.resource;
        if (!byResource[resName]) {
            byResource[resName] = {
                required: 0,
                verifiedFulfilled: 0,
                pendingReported: 0,
                remaining: 0,
                unit: item.unit || 'units',
            };
        }
        byResource[resName].verifiedFulfilled += item.quantity || 0;
    }

    for (const shortage of incident.resourceShortages || []) {
        const resName =
            normalizeResourceName(shortage.resource) || shortage.resource;
        if (!byResource[resName]) {
            byResource[resName] = {
                required: shortage.required || 0,
                verifiedFulfilled: shortage.fulfilled || 0,
                pendingReported: 0,
                remaining: shortage.remaining || 0,
                unit: shortage.unit || 'units',
            };
        } else {
            byResource[resName].required = shortage.required;
            byResource[resName].verifiedFulfilled = shortage.fulfilled;
            byResource[resName].remaining = shortage.remaining;
            byResource[resName].unit = shortage.unit;
        }
    }

    for (const [resName, pending] of pendingByResource.entries()) {
        if (!byResource[resName]) {
            byResource[resName] = {
                required: 0,
                verifiedFulfilled: 0,
                pendingReported: pending.quantity,
                remaining: 0,
                unit: pending.unit,
            };
        } else {
            byResource[resName].pendingReported = pending.quantity;
        }
    }

    return {
        pendingFulfillments: Array.from(pendingByResource.values()),
        fulfillmentSummary: {
            total: records.length,
            byStatus,
            byResource,
        },
        fulfillments: records.map(formatFulfillment),
    };
};
