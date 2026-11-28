import mongoose from 'mongoose';
import Assignment, {
    ACTIVE_ASSIGNMENT_STATUSES,
} from '../../models/Assignment.model.js';
import Incident from '../../models/Incident.model.js';
import Organization from '../../models/Organization.model.js';
import Volunteer from '../../models/Volunteer.model.js';
import {
    deriveIncidentRequirements,
    normalizeResourceName,
} from '../incident/resourceGap.service.js';
import { recalculateIncidentVolunteerRequirements } from '../incident/volunteerEstimation.service.js';
import {
    ASSIGNMENT_EVENTS,
    publishAssignmentEvent,
} from '../notification/assignmentNotification.service.js';
import { notifyAssignmentLifecycleEvent } from '../notification/notificationDispatch.service.js';
import { AUDIT_ACTIONS } from '../../models/AuditLog.model.js';
import { createAuditLog } from '../audit/auditLog.service.js';
import {
    emitVictimIncidentUpdate,
    toGeoPointObject,
} from '../../realtime/victimUpdates.js';

export class AssignmentError extends Error {
    constructor(message, statusCode = 400) {
        super(message);
        this.name = 'AssignmentError';
        this.statusCode = statusCode;
    }
}

export const ALLOWED_ASSIGNMENT_TRANSITIONS = {
    pending: new Set(['accepted', 'rejected', 'cancelled']),
    accepted: new Set(['in_progress', 'cancelled']),
    in_progress: new Set(['completed', 'cancelled']),
    rejected: new Set(),
    completed: new Set(),
    cancelled: new Set(),
};

const NON_ASSIGNABLE_INCIDENT_STATUSES = new Set([
    'resolved',
    'closed',
    'rejected',
]);

const isTransactionUnsupportedError = (error) =>
    error?.code === 20 ||
    /Transaction numbers are only allowed|does not support retryable writes/i.test(
        error?.message || ''
    );

const assertValidTransition = (currentStatus, targetStatus) => {
    const allowed = ALLOWED_ASSIGNMENT_TRANSITIONS[currentStatus];
    if (!allowed || !allowed.has(targetStatus)) {
        throw new AssignmentError(
            `Invalid assignment status transition: '${currentStatus}' -> '${targetStatus}'`,
            409
        );
    }
};

const releaseVolunteerReservation = async (volunteerId, assignmentId) => {
    const volunteer = await Volunteer.findById(volunteerId).select(
        'availability activeAssignmentId needsAssistance'
    );
    if (!volunteer) return null;

    if (
        volunteer.activeAssignmentId &&
        volunteer.activeAssignmentId.toString() !== assignmentId.toString()
    ) {
        return volunteer;
    }

    const shouldRestoreAvailable =
        volunteer.availability === 'busy' && !volunteer.needsAssistance;

    return Volunteer.findOneAndUpdate(
        {
            _id: volunteerId,
            $or: [
                { activeAssignmentId: assignmentId },
                { activeAssignmentId: null },
            ],
        },
        {
            $set: {
                activeAssignmentId: null,
                lastStatusUpdatedAt: new Date(),
                ...(shouldRestoreAvailable ? { availability: 'available' } : {}),
            },
        },
        { returnDocument: 'after' }
    );
};

const findVolunteerForUser = async (userId) => {
    const volunteer = await Volunteer.findOne({ userId });
    if (!volunteer) {
        throw new AssignmentError('Volunteer profile not found', 404);
    }
    return volunteer;
};

const evaluateVolunteerSuitability = ({ incident, volunteer }) => {
    const derived = deriveIncidentRequirements({ incident });

    const requiredSkills = Array.from(
        new Set([
            ...(incident.requiredSkills || []),
            ...(derived.requiredSkills || []),
        ])
    );
    const requiredEquipment = Array.from(
        new Set([
            ...(incident.requiredEquipment || []),
            ...(derived.requiredEquipment || []),
        ])
    );

    if (requiredSkills.length === 0 && requiredEquipment.length === 0) {
        return { suitable: true, requiredSkills, requiredEquipment };
    }

    const volSkills = new Set(
        (volunteer.skills || []).map((s) => s.trim().toLowerCase())
    );
    const volEquipment = new Set(
        (volunteer.equipment || []).map((e) => e.trim().toLowerCase())
    );

    const matchedSkills = requiredSkills.filter((s) =>
        volSkills.has(s.toLowerCase())
    );
    const matchedEquipment = requiredEquipment.filter((e) =>
        volEquipment.has(e.toLowerCase())
    );

    const neededResources = new Set(
        (derived.requiredResources || []).map((r) => r.resource)
    );
    let hasMatchingVerifiedCapacity = false;
    if (volunteer.verifiedCapacity) {
        const entries =
            volunteer.verifiedCapacity instanceof Map
                ? Array.from(volunteer.verifiedCapacity.entries())
                : Object.entries(volunteer.verifiedCapacity);
        hasMatchingVerifiedCapacity = entries.some(([key, val]) => {
            const norm = normalizeResourceName(key);
            return (
                norm &&
                neededResources.has(norm) &&
                typeof val === 'number' &&
                val > 0
            );
        });
    }

    const suitable =
        matchedSkills.length > 0 ||
        matchedEquipment.length > 0 ||
        hasMatchingVerifiedCapacity;

    return {
        suitable,
        requiredSkills,
        requiredEquipment,
    };
};

const reserveVolunteerAndCreateAssignment = async ({
    assignmentId,
    incidentId,
    volunteerId,
    orgId,
    coordinatorId,
    requiredSkills,
    requiredEquipment,
    assignmentCreator = (docs, opts) => Assignment.create(docs, opts),
}) => {
    const now = new Date();

    const executeWrite = async (session = null) => {
        const sessionOpts = session ? { session } : {};

        const reservedVolunteer = await Volunteer.findOneAndUpdate(
            {
                _id: volunteerId,
                orgId,
                availability: 'available',
                activeAssignmentId: null,
                needsAssistance: false,
            },
            {
                $set: {
                    availability: 'busy',
                    activeAssignmentId: assignmentId,
                    lastStatusUpdatedAt: now,
                },
            },
            {
                returnDocument: 'after',
                ...sessionOpts,
            }
        );

        if (!reservedVolunteer) {
            throw new AssignmentError(
                'Volunteer is no longer available for assignment',
                409
            );
        }

        const created = await assignmentCreator(
            [
                {
                    _id: assignmentId,
                    incidentId,
                    volunteerId,
                    orgId,
                    assignedBy: coordinatorId,
                    status: 'pending',
                    requiredSkills,
                    requiredEquipment,
                    assignedAt: now,
                },
            ],
            sessionOpts
        );

        return Array.isArray(created) ? created[0] : created;
    };

    const session = await mongoose.startSession();
    try {
        session.startTransaction();
        const assignment = await executeWrite(session);
        await session.commitTransaction();
        return assignment;
    } catch (error) {
        if (session.inTransaction()) {
            await session.abortTransaction();
        }
        if (!isTransactionUnsupportedError(error)) {
            throw error;
        }
    } finally {
        await session.endSession();
    }

    let reserved = false;
    try {
        const reservedVolunteer = await Volunteer.findOneAndUpdate(
            {
                _id: volunteerId,
                orgId,
                availability: 'available',
                activeAssignmentId: null,
                needsAssistance: false,
            },
            {
                $set: {
                    availability: 'busy',
                    activeAssignmentId: assignmentId,
                    lastStatusUpdatedAt: now,
                },
            },
            { returnDocument: 'after' }
        );

        if (!reservedVolunteer) {
            throw new AssignmentError(
                'Volunteer is no longer available for assignment',
                409
            );
        }
        reserved = true;

        const created = await assignmentCreator([
            {
                _id: assignmentId,
                incidentId,
                volunteerId,
                orgId,
                assignedBy: coordinatorId,
                status: 'pending',
                requiredSkills,
                requiredEquipment,
                assignedAt: now,
            },
        ]);

        return Array.isArray(created) ? created[0] : created;
    } catch (fallbackError) {
        if (reserved) {
            await Volunteer.updateOne(
                {
                    _id: volunteerId,
                    activeAssignmentId: assignmentId,
                },
                {
                    $set: {
                        availability: 'available',
                        activeAssignmentId: null,
                        lastStatusUpdatedAt: new Date(),
                    },
                }
            ).catch((rbErr) => {
                console.error(
                    `[Assignment] Failed to roll back reservation for volunteer ${volunteerId}:`,
                    rbErr.message
                );
            });
        }
        throw fallbackError;
    }
};

export const createAssignment = async (
    {
        incidentId,
        volunteerId,
        coordinatorId,
        orgId,
        actorRole = 'coordinator',
        requestContext = {},
    },
    deps = {}
) => {
    if (!mongoose.isValidObjectId(incidentId)) {
        throw new AssignmentError('Invalid incident ID', 400);
    }
    if (!mongoose.isValidObjectId(volunteerId)) {
        throw new AssignmentError('Invalid volunteer ID', 400);
    }
    if (
        !mongoose.isValidObjectId(coordinatorId) ||
        !mongoose.isValidObjectId(orgId)
    ) {
        throw new AssignmentError('Invalid coordinator or organization ID', 400);
    }

    const [incident, volunteer] = await Promise.all([
        Incident.findById(incidentId),
        Volunteer.findById(volunteerId),
    ]);

    if (!incident) {
        throw new AssignmentError('Incident not found', 404);
    }
    if (incident.orgId.toString() !== orgId.toString()) {
        throw new AssignmentError(
            'Forbidden: incident does not belong to your organization',
            403
        );
    }
    if (NON_ASSIGNABLE_INCIDENT_STATUSES.has(incident.status)) {
        throw new AssignmentError(
            `Cannot assign volunteer to an incident with status '${incident.status}'`,
            409
        );
    }

    if (!volunteer) {
        throw new AssignmentError('Volunteer not found', 404);
    }
    if (volunteer.orgId.toString() !== orgId.toString()) {
        throw new AssignmentError(
            'Forbidden: volunteer does not belong to your organization',
            403
        );
    }

    const existingActiveForIncident = await Assignment.findOne({
        incidentId,
        volunteerId,
        status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
    })
        .select('_id status')
        .lean();

    if (existingActiveForIncident) {
        throw new AssignmentError(
            'Volunteer already has an active assignment for this incident',
            409
        );
    }

    // Prevent multiple active assignments for a single-rescuer emergency
    const requiredAdditional =
        incident.volunteerRequirement?.estimatedAdditionalVolunteers;
    if (!requiredAdditional || requiredAdditional <= 1) {
        const anyActiveForIncident = await Assignment.findOne({
            incidentId,
            status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
        })
            .select('_id volunteerId status')
            .lean();
        if (anyActiveForIncident) {
            throw new AssignmentError(
                'Incident already has an active volunteer assignment',
                409
            );
        }
    }

    if (volunteer.needsAssistance) {
        throw new AssignmentError(
            'Volunteer currently needs assistance and cannot be assigned',
            409
        );
    }
    if (volunteer.activeAssignmentId) {
        throw new AssignmentError(
            'Volunteer already has an active assignment',
            409
        );
    }
    if (volunteer.availability !== 'available') {
        throw new AssignmentError(
            `Volunteer is currently '${volunteer.availability}' and cannot be assigned`,
            409
        );
    }

    const { suitable, requiredSkills, requiredEquipment } =
        evaluateVolunteerSuitability({ incident, volunteer });

    if (!suitable) {
        throw new AssignmentError(
            'Volunteer lacks the required skills, equipment, or capacity for this incident',
            400
        );
    }

    const assignmentId = new mongoose.Types.ObjectId();

    try {
        const assignment = await reserveVolunteerAndCreateAssignment({
            assignmentId,
            incidentId: incident._id,
            volunteerId: volunteer._id,
            orgId: incident.orgId,
            coordinatorId,
            requiredSkills,
            requiredEquipment,
            ...(deps.assignmentCreator
                ? { assignmentCreator: deps.assignmentCreator }
                : {}),
        });

        console.log(
            `[Assignment] Created ${assignment._id} (incident=${incident._id}, volunteer=${volunteer._id})`
        );

        const notifyFn = deps.publishEvent || publishAssignmentEvent;
        await notifyFn({
            eventType: ASSIGNMENT_EVENTS.CREATED,
            assignment,
            actorId: coordinatorId,
        });

        await notifyAssignmentLifecycleEvent({
            assignment,
            volunteerUserId: volunteer.userId || null,
            type: 'ASSIGNMENT_OFFERED',
            actorId: coordinatorId,
            title: 'New assignment offered',
            message: `You have been offered an assignment for ${incident.summary}.`,
            priority: incident.urgency === 'critical' ? 'critical' : 'high',
            notifyVolunteer: true,
            idempotencyKeyPrefix: `asg:${assignment._id}:offered`,
        });

        await notifyAssignmentLifecycleEvent({
            assignment,
            type: 'ASSIGNMENT_CREATED',
            actorId: coordinatorId,
            title: 'Assignment created',
            message: `Volunteer ${volunteer.name} was assigned to ${incident.summary}.`,
            priority: 'normal',
            notifyCoordinators: true,
            idempotencyKeyPrefix: `asg:${assignment._id}:created`,
        });

        await emitVictimIncidentUpdate({
            incidentId: incident._id,
            orgId: assignment.orgId,
            type: 'volunteer_assigned',
            stage: 'volunteer_assigned',
            text: `Volunteer assigned: ${volunteer.name}.`,
            assignmentId: assignment._id,
            volunteerName: volunteer.name,
            incidentLocation: toGeoPointObject(incident.location?.coordinates),
            responderLocation: toGeoPointObject(volunteer.location?.coordinates),
        });

        await createAuditLog(
            {
                orgId: assignment.orgId,
                actorId: coordinatorId,
                actorRole,
                actorType: 'user',
                action: AUDIT_ACTIONS.ASSIGNMENT_CREATED,
                entityType: 'assignment',
                entityId: assignment._id,
                description: `Assigned volunteer ${volunteer._id} to incident ${incident._id}`,
                changes: {
                    before: null,
                    after: {
                        status: assignment.status,
                        incidentId: incident._id.toString(),
                        volunteerId: volunteer._id.toString(),
                    },
                },
                requestContext,
            },
            { critical: true }
        );

        return assignment;
    } catch (error) {
        if (error?.code === 11000) {
            throw new AssignmentError(
                'Duplicate active assignment for this incident and volunteer',
                409
            );
        }
        throw error;
    }
};

export const respondToAssignment = async (
    {
        assignmentId,
        userId,
        action,
        rejectionReason = null,
        requestContext = {},
    },
    deps = {}
) => {
    if (!mongoose.isValidObjectId(assignmentId)) {
        throw new AssignmentError('Invalid assignment ID', 400);
    }
    if (action !== 'accept' && action !== 'reject') {
        throw new AssignmentError(
            "Invalid response action: expected 'accept' or 'reject'",
            400
        );
    }

    const [assignment, volunteer] = await Promise.all([
        Assignment.findById(assignmentId),
        findVolunteerForUser(userId),
    ]);

    if (!assignment) {
        throw new AssignmentError('Assignment not found', 404);
    }
    if (
        assignment.volunteerId.toString() !== volunteer._id.toString() ||
        assignment.orgId.toString() !== volunteer.orgId.toString()
    ) {
        throw new AssignmentError(
            'Forbidden: you are not assigned to this assignment',
            403
        );
    }

    const targetStatus = action === 'accept' ? 'accepted' : 'rejected';
    assertValidTransition(assignment.status, targetStatus);

    const now = new Date();
    const updateFields =
        action === 'accept'
            ? { status: 'accepted', respondedAt: now }
            : {
                  status: 'rejected',
                  respondedAt: now,
                  rejectionReason:
                      typeof rejectionReason === 'string' && rejectionReason.trim()
                          ? rejectionReason.trim()
                          : null,
              };

    const updated = await Assignment.findOneAndUpdate(
        {
            _id: assignment._id,
            status: 'pending',
            volunteerId: volunteer._id,
        },
        { $set: updateFields },
        { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
        throw new AssignmentError(
            'Assignment state changed concurrently; cannot respond',
            409
        );
    }

    if (action === 'accept') {
        await Incident.updateOne(
            {
                _id: assignment.incidentId,
                orgId: assignment.orgId,
                status: {
                    $in: ['open', 'active', 'pending_review', 'awaiting_volunteer'],
                },
            },
            {
                $set: {
                    assignedVolunteerId: volunteer._id,
                    status: 'dispatched',
                },
            }
        );

        // If incident was already dispatched, still record assignedVolunteerId if empty
        await Incident.updateOne(
            {
                _id: assignment.incidentId,
                orgId: assignment.orgId,
                assignedVolunteerId: null,
            },
            { $set: { assignedVolunteerId: volunteer._id } }
        );

        console.log(`[Assignment] Accepted ${updated._id} by volunteer ${volunteer._id}`);

        const notifyFn = deps.publishEvent || publishAssignmentEvent;
        await notifyFn({
            eventType: ASSIGNMENT_EVENTS.ACCEPTED,
            assignment: updated,
            actorId: userId,
        });

        await notifyAssignmentLifecycleEvent({
            assignment: updated,
            type: 'ASSIGNMENT_ACCEPTED',
            actorId: userId,
            title: 'Assignment accepted',
            message: `${volunteer.name} accepted assignment ${updated._id}.`,
            priority: 'normal',
            notifyCoordinators: true,
            idempotencyKeyPrefix: `asg:${updated._id}:accepted`,
        });

        await emitVictimIncidentUpdate({
            incidentId: updated.incidentId,
            orgId: updated.orgId,
            type: 'volunteer_assigned',
            stage: 'assignment_accepted',
            text: `Volunteer accepted assignment (${volunteer.name}).`,
            assignmentId: updated._id,
            volunteerName: volunteer.name,
            responderLocation: toGeoPointObject(volunteer.location?.coordinates),
        });

        await createAuditLog(
            {
                orgId: updated.orgId,
                actorId: userId,
                actorRole: 'volunteer',
                actorType: 'user',
                action: AUDIT_ACTIONS.ASSIGNMENT_ACCEPTED,
                entityType: 'assignment',
                entityId: updated._id,
                description: `Volunteer ${volunteer._id} accepted assignment for incident ${updated.incidentId}`,
                changes: {
                    before: { status: 'pending' },
                    after: {
                        status: 'accepted',
                        incidentId: updated.incidentId.toString(),
                        volunteerId: volunteer._id.toString(),
                    },
                },
                requestContext,
            },
            { critical: true }
        );

        return updated;
    }

    // Rejection path: release reservation, record decline, recalculate requirements
    await releaseVolunteerReservation(volunteer._id, updated._id);
    await Incident.updateOne(
        { _id: assignment.incidentId, orgId: assignment.orgId },
        {
            $addToSet: { declinedVolunteerIds: volunteer._id },
        }
    );
    await Incident.updateOne(
        {
            _id: assignment.incidentId,
            orgId: assignment.orgId,
            assignedVolunteerId: volunteer._id,
        },
        { $set: { assignedVolunteerId: null } }
    );
    await recalculateIncidentVolunteerRequirements(assignment.incidentId);

    console.log(`[Assignment] Rejected ${updated._id} by volunteer ${volunteer._id}`);

    const notifyFn = deps.publishEvent || publishAssignmentEvent;
    await notifyFn({
        eventType: ASSIGNMENT_EVENTS.REJECTED,
        assignment: updated,
        actorId: userId,
        metadata: { rejectionReason: updated.rejectionReason },
    });

    await notifyAssignmentLifecycleEvent({
        assignment: updated,
        type: 'ASSIGNMENT_REJECTED',
        actorId: userId,
        title: 'Assignment rejected',
        message: `${volunteer.name} rejected assignment ${updated._id}.`,
        priority: 'high',
        notifyCoordinators: true,
        metadata: { rejectionReason: updated.rejectionReason },
        idempotencyKeyPrefix: `asg:${updated._id}:rejected`,
    });

    await createAuditLog(
        {
            orgId: updated.orgId,
            actorId: userId,
            actorRole: 'volunteer',
            actorType: 'user',
            action: AUDIT_ACTIONS.ASSIGNMENT_REJECTED,
            entityType: 'assignment',
            entityId: updated._id,
            description: `Volunteer ${volunteer._id} rejected assignment for incident ${updated.incidentId}`,
            changes: {
                before: { status: 'pending' },
                after: {
                    status: 'rejected',
                    rejectionReason: updated.rejectionReason,
                    incidentId: updated.incidentId.toString(),
                    volunteerId: volunteer._id.toString(),
                },
            },
            requestContext,
        },
        { critical: true }
    );

    return updated;
};

export const startAssignment = async (
    { assignmentId, userId, requestContext = {} },
    deps = {}
) => {
    if (!mongoose.isValidObjectId(assignmentId)) {
        throw new AssignmentError('Invalid assignment ID', 400);
    }

    const [assignment, volunteer] = await Promise.all([
        Assignment.findById(assignmentId),
        findVolunteerForUser(userId),
    ]);

    if (!assignment) {
        throw new AssignmentError('Assignment not found', 404);
    }
    if (
        assignment.volunteerId.toString() !== volunteer._id.toString() ||
        assignment.orgId.toString() !== volunteer.orgId.toString()
    ) {
        throw new AssignmentError(
            'Forbidden: you are not assigned to this assignment',
            403
        );
    }

    assertValidTransition(assignment.status, 'in_progress');

    const updated = await Assignment.findOneAndUpdate(
        {
            _id: assignment._id,
            status: 'accepted',
            volunteerId: volunteer._id,
        },
        {
            $set: {
                status: 'in_progress',
                startedAt: new Date(),
            },
        },
        { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
        throw new AssignmentError(
            'Assignment state changed concurrently; cannot start',
            409
        );
    }

    console.log(`[Assignment] Started ${updated._id} by volunteer ${volunteer._id}`);

    const notifyFn = deps.publishEvent || publishAssignmentEvent;
    await notifyFn({
        eventType: ASSIGNMENT_EVENTS.STARTED,
        assignment: updated,
        actorId: userId,
    });

    await notifyAssignmentLifecycleEvent({
        assignment: updated,
        type: 'ASSIGNMENT_STATUS_CHANGED',
        actorId: userId,
        title: 'Assignment in progress',
        message: `${volunteer.name} started work on assignment ${updated._id}.`,
        priority: 'normal',
        notifyCoordinators: true,
        metadata: { fromStatus: 'accepted', toStatus: 'in_progress' },
        idempotencyKeyPrefix: `asg:${updated._id}:started`,
    });

    await emitVictimIncidentUpdate({
        incidentId: updated.incidentId,
        orgId: updated.orgId,
        type: 'volunteer_location',
        stage: 'volunteer_en_route',
        text: `Volunteer en route: ${volunteer.name}.`,
        assignmentId: updated._id,
        volunteerName: volunteer.name,
        responderLocation: toGeoPointObject(volunteer.location?.coordinates),
    });

    await createAuditLog(
        {
            orgId: updated.orgId,
            actorId: userId,
            actorRole: 'volunteer',
            actorType: 'user',
            action: AUDIT_ACTIONS.ASSIGNMENT_STARTED,
            entityType: 'assignment',
            entityId: updated._id,
            description: `Volunteer ${volunteer._id} started assignment for incident ${updated.incidentId}`,
            changes: {
                before: { status: 'accepted' },
                after: {
                    status: 'in_progress',
                    incidentId: updated.incidentId.toString(),
                    volunteerId: volunteer._id.toString(),
                },
            },
            requestContext,
        },
        { critical: true }
    );

    return updated;
};

const applyVerifiedFulfillment = async ({
    incidentId,
    orgId,
    verifiedRescuedCount = null,
    verifiedFulfilledResources = [],
}) => {
    const incident = await Incident.findOne({ _id: incidentId, orgId });
    if (!incident) return;

    let changed = false;

    if (
        typeof verifiedRescuedCount === 'number' &&
        Number.isFinite(verifiedRescuedCount) &&
        verifiedRescuedCount > 0
    ) {
        incident.rescuedCount = (incident.rescuedCount || 0) + verifiedRescuedCount;
        changed = true;
    }

    if (
        Array.isArray(verifiedFulfilledResources) &&
        verifiedFulfilledResources.length > 0
    ) {
        const fulfilledMap = new Map();
        for (const item of incident.fulfilledResources || []) {
            const norm = normalizeResourceName(item.resource);
            if (!norm) continue;
            fulfilledMap.set(norm, {
                resource: norm,
                quantity: item.quantity || 0,
                unit: item.unit || 'units',
            });
        }

        for (const entry of verifiedFulfilledResources) {
            const norm = normalizeResourceName(entry?.resource);
            if (
                !norm ||
                typeof entry.quantity !== 'number' ||
                !Number.isFinite(entry.quantity) ||
                entry.quantity <= 0
            ) {
                continue;
            }

            const existing = fulfilledMap.get(norm);
            if (existing) {
                existing.quantity += entry.quantity;
            } else {
                fulfilledMap.set(norm, {
                    resource: norm,
                    quantity: entry.quantity,
                    unit: entry.unit || 'units',
                });
            }
            changed = true;
        }

        if (changed) {
            incident.fulfilledResources = Array.from(fulfilledMap.values());
        }
    }

    if (changed) {
        await incident.save();
    }
};

export const completeAssignment = async (
    {
        assignmentId,
        userId,
        verifiedRescuedCount = null,
        verifiedFulfilledResources = [],
        requestContext = {},
    },
    deps = {}
) => {
    if (!mongoose.isValidObjectId(assignmentId)) {
        throw new AssignmentError('Invalid assignment ID', 400);
    }

    const [assignment, volunteer] = await Promise.all([
        Assignment.findById(assignmentId),
        findVolunteerForUser(userId),
    ]);

    if (!assignment) {
        throw new AssignmentError('Assignment not found', 404);
    }
    if (
        assignment.volunteerId.toString() !== volunteer._id.toString() ||
        assignment.orgId.toString() !== volunteer.orgId.toString()
    ) {
        throw new AssignmentError(
            'Forbidden: you are not assigned to this assignment',
            403
        );
    }

    assertValidTransition(assignment.status, 'completed');

    const updated = await Assignment.findOneAndUpdate(
        {
            _id: assignment._id,
            status: 'in_progress',
            volunteerId: volunteer._id,
        },
        {
            $set: {
                status: 'completed',
                completedAt: new Date(),
            },
        },
        { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
        throw new AssignmentError(
            'Assignment state changed concurrently; cannot complete',
            409
        );
    }

    await releaseVolunteerReservation(volunteer._id, updated._id);

    const otherActiveCount = await Assignment.countDocuments({
        incidentId: assignment.incidentId,
        status: { $in: ['accepted', 'in_progress'] },
    });

    await Incident.updateOne(
        {
            _id: assignment.incidentId,
            orgId: assignment.orgId,
            assignedVolunteerId: volunteer._id,
        },
        { $set: { assignedVolunteerId: null } }
    );

    // Apply verified operational fulfillment only when explicitly provided
    if (
        (typeof verifiedRescuedCount === 'number' && verifiedRescuedCount > 0) ||
        (Array.isArray(verifiedFulfilledResources) &&
            verifiedFulfilledResources.length > 0)
    ) {
        await applyVerifiedFulfillment({
            incidentId: assignment.incidentId,
            orgId: assignment.orgId,
            verifiedRescuedCount,
            verifiedFulfilledResources,
        });
    }

    if (otherActiveCount === 0) {
        await Incident.updateOne(
            {
                _id: assignment.incidentId,
                orgId: assignment.orgId,
                status: 'dispatched',
            },
            { $set: { status: 'open' } }
        );
    }

    const recalculated = await recalculateIncidentVolunteerRequirements(assignment.incidentId);

    if (otherActiveCount === 0) {
        const incAfterRecalc = await Incident.findById(assignment.incidentId)
            .select('status orgId resourceShortages volunteerRequirement')
            .lean();
        const remainingVols =
            recalculated?.volunteerRequirement?.remaining ??
            incAfterRecalc?.volunteerRequirement?.remaining ??
            0;
        const hasRemainingShortages = Array.isArray(incAfterRecalc?.resourceShortages)
            ? incAfterRecalc.resourceShortages.some((s) => (s.remainingQuantity || 0) > 0)
            : false;

        if (remainingVols <= 0 && !hasRemainingShortages) {
            const orgDoc = await Organization.findById(assignment.orgId)
                .select('isDemo')
                .lean();
            if (!orgDoc?.isDemo) {
                await Incident.updateOne(
                    {
                        _id: assignment.incidentId,
                        orgId: assignment.orgId,
                        status: { $in: ['open', 'active', 'dispatched', 'awaiting_volunteer'] },
                    },
                    { $set: { status: 'resolved' } }
                );
            }
        }
    }

    console.log(`[Assignment] Completed ${updated._id} by volunteer ${volunteer._id}`);

    const notifyFn = deps.publishEvent || publishAssignmentEvent;
    await notifyFn({
        eventType: ASSIGNMENT_EVENTS.COMPLETED,
        assignment: updated,
        actorId: userId,
    });

    await notifyAssignmentLifecycleEvent({
        assignment: updated,
        type: 'ASSIGNMENT_COMPLETED',
        actorId: userId,
        title: 'Assignment completed',
        message: `${volunteer.name} completed assignment ${updated._id}.`,
        priority: 'normal',
        notifyCoordinators: true,
        idempotencyKeyPrefix: `asg:${updated._id}:completed`,
    });

    await emitVictimIncidentUpdate({
        incidentId: updated.incidentId,
        orgId: updated.orgId,
        type: 'processing',
        stage: 'rescue_completed',
        text: `Rescue operation completed by ${volunteer.name}.`,
        assignmentId: updated._id,
        volunteerName: volunteer.name,
        etaMinutes: 0,
    });

    await createAuditLog(
        {
            orgId: updated.orgId,
            actorId: userId,
            actorRole: 'volunteer',
            actorType: 'user',
            action: AUDIT_ACTIONS.ASSIGNMENT_COMPLETED,
            entityType: 'assignment',
            entityId: updated._id,
            description: `Volunteer ${volunteer._id} completed assignment for incident ${updated.incidentId}`,
            changes: {
                before: { status: 'in_progress' },
                after: {
                    status: 'completed',
                    incidentId: updated.incidentId.toString(),
                    volunteerId: volunteer._id.toString(),
                    verifiedRescuedCount,
                },
            },
            requestContext,
        },
        { critical: true }
    );

    return updated;
};

export const cancelAssignment = async (
    {
        assignmentId,
        orgIds = [],
        coordinatorId = null,
        actorRole = 'coordinator',
        cancellationReason = null,
        requestContext = {},
    },
    deps = {}
) => {
    if (!mongoose.isValidObjectId(assignmentId)) {
        throw new AssignmentError('Invalid assignment ID', 400);
    }

    const assignment = await Assignment.findById(assignmentId);
    if (!assignment) {
        throw new AssignmentError('Assignment not found', 404);
    }

    const hasOrgAccess = (orgIds || []).some(
        (id) => id.toString() === assignment.orgId.toString()
    );
    if (!hasOrgAccess) {
        throw new AssignmentError(
            'Forbidden: assignment does not belong to your organization',
            403
        );
    }

    const expectedStatus = assignment.status;
    assertValidTransition(expectedStatus, 'cancelled');

    const updated = await Assignment.findOneAndUpdate(
        {
            _id: assignment._id,
            status: expectedStatus,
        },
        {
            $set: {
                status: 'cancelled',
                cancelledAt: new Date(),
                cancellationReason:
                    typeof cancellationReason === 'string' &&
                    cancellationReason.trim()
                        ? cancellationReason.trim()
                        : null,
            },
        },
        { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
        throw new AssignmentError(
            'Assignment state changed concurrently; cannot cancel',
            409
        );
    }

    await releaseVolunteerReservation(assignment.volunteerId, updated._id);

    const otherActiveCount = await Assignment.countDocuments({
        incidentId: assignment.incidentId,
        status: { $in: ['accepted', 'in_progress'] },
    });

    await Incident.updateOne(
        {
            _id: assignment.incidentId,
            orgId: assignment.orgId,
            assignedVolunteerId: assignment.volunteerId,
        },
        { $set: { assignedVolunteerId: null } }
    );

    if (otherActiveCount === 0) {
        await Incident.updateOne(
            {
                _id: assignment.incidentId,
                orgId: assignment.orgId,
                status: 'dispatched',
            },
            { $set: { status: 'open' } }
        );
    }

    await recalculateIncidentVolunteerRequirements(assignment.incidentId);

    console.log(`[Assignment] Cancelled ${updated._id} (from '${expectedStatus}')`);

    const notifyFn = deps.publishEvent || publishAssignmentEvent;
    await notifyFn({
        eventType: ASSIGNMENT_EVENTS.CANCELLED,
        assignment: updated,
        actorId: coordinatorId,
        metadata: { cancellationReason: updated.cancellationReason },
    });

    const assignedVolunteer = await Volunteer.findById(assignment.volunteerId)
        .select('userId')
        .lean();

    await notifyAssignmentLifecycleEvent({
        assignment: updated,
        volunteerUserId: assignedVolunteer?.userId || null,
        type: 'ASSIGNMENT_CANCELLED',
        actorId: coordinatorId,
        title: 'Assignment cancelled',
        message: `Assignment ${updated._id} was cancelled by a coordinator.`,
        priority: 'high',
        notifyVolunteer: true,
        notifyCoordinators: true,
        metadata: { cancellationReason: updated.cancellationReason },
        idempotencyKeyPrefix: `asg:${updated._id}:cancelled`,
    });

    await createAuditLog(
        {
            orgId: updated.orgId,
            actorId: coordinatorId,
            actorRole: coordinatorId ? actorRole : 'system',
            actorType: coordinatorId ? 'user' : 'system',
            action: AUDIT_ACTIONS.ASSIGNMENT_CANCELLED,
            entityType: 'assignment',
            entityId: updated._id,
            description: `Assignment ${updated._id} cancelled for incident ${updated.incidentId}`,
            changes: {
                before: { status: expectedStatus },
                after: {
                    status: 'cancelled',
                    cancellationReason: updated.cancellationReason,
                    incidentId: updated.incidentId.toString(),
                    volunteerId: updated.volunteerId.toString(),
                },
            },
            requestContext,
        },
        { critical: true }
    );

    return updated;
};

export const getAssignmentById = async ({ assignmentId, user }) => {
    if (!mongoose.isValidObjectId(assignmentId)) {
        throw new AssignmentError('Invalid assignment ID', 400);
    }

    const assignment = await Assignment.findById(assignmentId)
        .populate('incidentId', 'type urgency summary locationText status volunteerRequirement')
        .populate('volunteerId', 'name phone equipment skills availability');

    if (!assignment) {
        throw new AssignmentError('Assignment not found', 404);
    }

    if (user.role === 'volunteer') {
        const volunteer = await findVolunteerForUser(user._id);
        const volId = assignment.volunteerId?._id || assignment.volunteerId;
        if (volId.toString() !== volunteer._id.toString()) {
            throw new AssignmentError(
                'Forbidden: you do not have access to this assignment',
                403
            );
        }
        return assignment;
    }

    const hasOrgAccess = (user.orgIds || []).some(
        (id) => id.toString() === assignment.orgId.toString()
    );
    if (!hasOrgAccess) {
        throw new AssignmentError(
            'Forbidden: assignment does not belong to your organization',
            403
        );
    }

    return assignment;
};

export const getAssignmentsByIncident = async ({ incidentId, orgIds = [] }) => {
    if (!mongoose.isValidObjectId(incidentId)) {
        throw new AssignmentError('Invalid incident ID', 400);
    }

    const incident = await Incident.findById(incidentId).select('_id orgId').lean();
    if (!incident) {
        throw new AssignmentError('Incident not found', 404);
    }

    const hasOrgAccess = (orgIds || []).some(
        (id) => id.toString() === incident.orgId.toString()
    );
    if (!hasOrgAccess) {
        throw new AssignmentError(
            'Forbidden: incident does not belong to your organization',
            403
        );
    }

    return Assignment.find({
        incidentId,
        orgId: incident.orgId,
    })
        .populate('volunteerId', 'name phone equipment skills availability')
        .sort({ assignedAt: -1 })
        .lean();
};

export const getAssignmentsForVolunteer = async ({ userId, status = null }) => {
    const volunteer = await findVolunteerForUser(userId);

    const query = {
        volunteerId: volunteer._id,
        orgId: volunteer.orgId,
    };

    if (status) {
        query.status = status;
    }

    return Assignment.find(query)
        .populate(
            'incidentId',
            'type urgency summary locationText location status peopleCount affectedCount volunteerRequirement'
        )
        .populate('assignedBy', 'name role')
        .sort({ assignedAt: -1 })
        .lean();
};
