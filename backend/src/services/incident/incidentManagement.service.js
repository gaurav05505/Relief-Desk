import mongoose from 'mongoose';
import Assignment, {
    ACTIVE_ASSIGNMENT_STATUSES,
    ASSIGNMENT_STATUSES,
} from '../../models/Assignment.model.js';
import Incident from '../../models/Incident.model.js';
import Message from '../../models/Message.model.js';
import {
    evaluateIncidentResources,
    normalizeResourceName,
} from './resourceGap.service.js';
import {
    estimateVolunteerRequirements,
    findEligibleOrgVolunteers,
} from './volunteerEstimation.service.js';
import { notifyIncidentEvent } from '../notification/notificationDispatch.service.js';
import { buildIncidentFulfillmentSummary } from './resourceFulfillment.service.js';
import { AUDIT_ACTIONS } from '../../models/AuditLog.model.js';
import { createAuditLog } from '../audit/auditLog.service.js';
import { emitVictimIncidentUpdate } from '../../realtime/victimUpdates.js';

const URGENCY_RANK = {
    low: 1,
    medium: 2,
    high: 3,
    critical: 4,
};

export class IncidentError extends Error {
    constructor(message, statusCode = 400) {
        super(message);
        this.name = 'IncidentError';
        this.statusCode = statusCode;
    }
}

export const ALLOWED_INCIDENT_TRANSITIONS = {
    pending_review: new Set(['open', 'active', 'awaiting_volunteer', 'rejected']),
    open: new Set([
        'active',
        'pending_review',
        'awaiting_volunteer',
        'dispatched',
        'resolved',
        'closed',
        'rejected',
    ]),
    active: new Set([
        'open',
        'pending_review',
        'awaiting_volunteer',
        'dispatched',
        'resolved',
        'closed',
        'rejected',
    ]),
    awaiting_volunteer: new Set([
        'open',
        'active',
        'pending_review',
        'dispatched',
        'resolved',
        'closed',
        'rejected',
    ]),
    dispatched: new Set([
        'open',
        'active',
        'awaiting_volunteer',
        'resolved',
        'closed',
    ]),
    resolved: new Set(['closed']),
    closed: new Set(),
    rejected: new Set(),
};

const TERMINAL_INCIDENT_STATUSES = new Set(['closed', 'rejected']);

const LIST_PROJECTION = {
    orgId: 1,
    type: 1,
    urgency: 1,
    summary: 1,
    description: 1,
    locationText: 1,
    location: 1,
    needsLocationReview: 1,
    locationConfidence: 1,
    locationSource: 1,
    affectedCount: 1,
    trappedCount: 1,
    injuredCount: 1,
    rescuedCount: 1,
    reportCount: 1,
    confidenceLevel: 1,
    volunteerRequirement: 1,
    status: 1,
    reviewStatus: 1,
    duplicateOf: 1,
    duplicateCandidateId: 1,
    duplicateResolution: 1,
    createdAt: 1,
    updatedAt: 1,
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const assertAuthorizedOrgIds = (user) => {
    const rawOrgIds = Array.isArray(user?.orgIds) ? user.orgIds : [];
    const validOrgIds = rawOrgIds
        .filter((id) => mongoose.isValidObjectId(id))
        .map((id) => new mongoose.Types.ObjectId(id.toString()));

    if (validOrgIds.length === 0) {
        throw new IncidentError(
            'Forbidden: user is not associated with any organization',
            403
        );
    }

    return validOrgIds;
};

const hasOrgAccess = (orgIds, targetOrgId) =>
    orgIds.some((id) => id.toString() === targetOrgId.toString());

const findAuthorizedIncident = async ({ incidentId, orgIds }) => {
    if (!mongoose.isValidObjectId(incidentId)) {
        throw new IncidentError('Invalid incident ID', 400);
    }

    const incident = await Incident.findById(incidentId);
    if (!incident) {
        throw new IncidentError('Incident not found', 404);
    }

    if (!hasOrgAccess(orgIds, incident.orgId)) {
        throw new IncidentError(
            'Forbidden: incident does not belong to your organization',
            403
        );
    }

    return incident;
};

const formatCountMetric = (metric) => ({
    reported:
        typeof metric?.reported === 'number' ? metric.reported : null,
    verified:
        typeof metric?.verified === 'number' ? metric.verified : null,
});

const formatIncidentListItem = (doc) => ({
    _id: doc._id,
    orgId: doc.orgId,
    title: doc.summary,
    summary: doc.summary,
    description: doc.description || '',
    category: doc.type,
    type: doc.type,
    urgency: doc.urgency,
    locationText: doc.locationText || '',
    location: doc.location?.coordinates?.length === 2
        ? {
              type: 'Point',
              coordinates: doc.location.coordinates,
          }
        : null,
    needsLocationReview: Boolean(doc.needsLocationReview),
    locationConfidence: doc.locationConfidence || 'none',
    locationSource: doc.locationSource || 'none',
    affectedCount: formatCountMetric(doc.affectedCount),
    trappedCount: formatCountMetric(doc.trappedCount),
    injuredCount: formatCountMetric(doc.injuredCount),
    rescuedCount: typeof doc.rescuedCount === 'number' ? doc.rescuedCount : 0,
    reportCount: doc.reportCount || 1,
    confidenceLevel: doc.confidenceLevel || 'medium',
    volunteerRequirement: doc.volunteerRequirement || {
        estimatedAdditionalVolunteers: null,
        requiredSkills: [],
        requiredEquipment: [],
        confidence: 'insufficient_capacity_data',
    },
    status: doc.status,
    reviewStatus: doc.reviewStatus,
    duplicateOf: doc.duplicateOf || null,
    duplicateCandidateId: doc.duplicateCandidateId || null,
    duplicateResolution: doc.duplicateResolution || {
        status: 'unresolved',
        canonicalIncidentId: null,
        resolvedBy: null,
        resolvedAt: null,
        reason: null,
    },
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
});

const buildAssignmentSummary = (assignments = []) => {
    const byStatus = {};
    for (const status of ASSIGNMENT_STATUSES) {
        byStatus[status] = 0;
    }

    const activeSet = new Set(ACTIVE_ASSIGNMENT_STATUSES);
    let activeCount = 0;

    const items = assignments.map((asg) => {
        if (asg.status in byStatus) {
            byStatus[asg.status] += 1;
        }
        if (activeSet.has(asg.status)) {
            activeCount += 1;
        }

        const populatedVol =
            asg.volunteerId && typeof asg.volunteerId === 'object' && asg.volunteerId._id
                ? asg.volunteerId
                : null;

        const populatedBy =
            asg.assignedBy && typeof asg.assignedBy === 'object' && asg.assignedBy._id
                ? asg.assignedBy
                : null;

        return {
            _id: asg._id,
            status: asg.status,
            volunteerId: populatedVol ? populatedVol._id : asg.volunteerId,
            volunteer: populatedVol
                ? {
                      _id: populatedVol._id,
                      name: populatedVol.name,
                      phone: populatedVol.phone,
                      skills: populatedVol.skills || [],
                      equipment: populatedVol.equipment || [],
                      availability: populatedVol.availability,
                  }
                : null,
            assignedBy: populatedBy
                ? {
                      _id: populatedBy._id,
                      name: populatedBy.name,
                      email: populatedBy.email,
                      role: populatedBy.role,
                  }
                : asg.assignedBy,
            requiredSkills: asg.requiredSkills || [],
            requiredEquipment: asg.requiredEquipment || [],
            assignedAt: asg.assignedAt,
            respondedAt: asg.respondedAt || null,
            startedAt: asg.startedAt || null,
            completedAt: asg.completedAt || null,
            cancelledAt: asg.cancelledAt || null,
            rejectionReason: asg.rejectionReason || null,
            cancellationReason: asg.cancellationReason || null,
        };
    });

    return {
        assignmentSummary: {
            total: items.length,
            activeCount,
            byStatus,
        },
        assignments: items,
    };
};

const formatIncidentDetails = ({
    incident,
    assignments = [],
    messages = [],
    linkedDuplicates = [],
    fulfillmentData = {
        pendingFulfillments: [],
        fulfillmentSummary: {
            total: 0,
            byStatus: { pending: 0, verified: 0, rejected: 0, cancelled: 0 },
            byResource: {},
        },
        fulfillments: [],
    },
}) => {
    const doc =
        typeof incident.toObject === 'function' ? incident.toObject() : incident;
    const { assignmentSummary, assignments: formattedAssignments } =
        buildAssignmentSummary(assignments);

    return {
        _id: doc._id,
        orgId: doc.orgId,
        title: doc.summary,
        summary: doc.summary,
        description: doc.description || '',
        additionalInfo: doc.additionalInfo || [],
        category: doc.type,
        type: doc.type,
        urgency: doc.urgency,
        locationText: doc.locationText || '',
        location: {
            text: doc.locationText || '',
            coordinates:
                doc.location?.coordinates?.length === 2
                    ? doc.location.coordinates
                    : null,
            needsReview: Boolean(doc.needsLocationReview),
            confidence: doc.locationConfidence || 'none',
            source: doc.locationSource || 'none',
        },
        affectedCount: formatCountMetric(doc.affectedCount),
        trappedCount: formatCountMetric(doc.trappedCount),
        injuredCount: formatCountMetric(doc.injuredCount),
        rescuedCount: typeof doc.rescuedCount === 'number' ? doc.rescuedCount : 0,
        aiExtraction: {
            confidenceLevel: doc.confidenceLevel || 'medium',
            confidenceReason: doc.confidenceReason || '',
            reports: messages.map((msg) => ({
                messageId: msg._id,
                rawText: msg.rawText,
                extractedData: msg.extractedData || null,
                triageOutcome: msg.triageOutcome || null,
                triageReason: msg.triageReason || null,
                createdAt: msg.createdAt,
            })),
        },
        requiredSkills: doc.requiredSkills || [],
        requiredEquipment: doc.requiredEquipment || [],
        requiredResources: doc.requiredResources || [],
        fulfilledResources: doc.fulfilledResources || [],
        pendingFulfillments: fulfillmentData.pendingFulfillments,
        resourceShortages: doc.resourceShortages || [],
        fulfillmentSummary: fulfillmentData.fulfillmentSummary,
        fulfillments: fulfillmentData.fulfillments,
        volunteerRequirement: doc.volunteerRequirement || {
            estimatedAdditionalVolunteers: null,
            requiredSkills: [],
            requiredEquipment: [],
            confidence: 'insufficient_capacity_data',
        },
        suggestedVolunteerId: doc.suggestedVolunteerId || null,
        suggestedVolunteers: doc.suggestedVolunteers || [],
        assignmentSummary,
        assignments: formattedAssignments,
        status: doc.status,
        reviewStatus: doc.reviewStatus,
        reviewedBy: doc.reviewedBy || null,
        reviewedAt: doc.reviewedAt || null,
        reviewReason: doc.reviewReason || null,
        reviewHistory: doc.reviewHistory || [],
        duplicateCandidateId: doc.duplicateCandidateId || null,
        duplicateOf: doc.duplicateOf || null,
        duplicateResolution: doc.duplicateResolution || {
            status: 'unresolved',
            canonicalIncidentId: null,
            resolvedBy: null,
            resolvedAt: null,
            reason: null,
        },
        linkedDuplicateIncidents: linkedDuplicates,
        lastStatusChangedBy: doc.lastStatusChangedBy || null,
        lastStatusChangedAt: doc.lastStatusChangedAt || null,
        lastStatusChangeReason: doc.lastStatusChangeReason || null,
        statusHistory: doc.statusHistory || [],
        reportCount: doc.reportCount || 1,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
    };
};

const loadIncidentDetailsContext = async (incident) => {
    const messageFilter =
        Array.isArray(incident.reportIds) && incident.reportIds.length > 0
            ? {
                  orgId: incident.orgId,
                  $or: [
                      { _id: { $in: incident.reportIds } },
                      { incidentId: incident._id },
                  ],
              }
            : {
                  orgId: incident.orgId,
                  incidentId: incident._id,
              };

    const [assignments, messages, linkedDuplicates, fulfillmentData] =
        await Promise.all([
            Assignment.find({ incidentId: incident._id, orgId: incident.orgId })
                .populate('volunteerId', 'name phone skills equipment availability')
                .populate('assignedBy', 'name email role')
                .sort({ assignedAt: -1 })
                .lean(),
            Message.find(messageFilter)
                .select('rawText extractedData triageOutcome triageReason createdAt')
                .sort({ createdAt: 1 })
                .lean(),
            Incident.find({ orgId: incident.orgId, duplicateOf: incident._id })
                .select('_id summary status reportCount duplicateResolution createdAt')
                .sort({ createdAt: 1 })
                .lean(),
            buildIncidentFulfillmentSummary({
                incident,
                orgId: incident.orgId,
            }),
        ]);

    return formatIncidentDetails({
        incident,
        assignments,
        messages,
        linkedDuplicates,
        fulfillmentData,
    });
};

const recomputeResourceAndVolunteerState = async (incident) => {
    const eligibleVolunteers = await findEligibleOrgVolunteers({
        orgId: incident.orgId,
        coordinates: incident.location?.coordinates || null,
        declinedVolunteerIds: incident.declinedVolunteerIds || [],
    });

    const estimation = estimateVolunteerRequirements({
        incident,
        availableVolunteers: eligibleVolunteers,
        declinedVolunteerIds: incident.declinedVolunteerIds || [],
    });

    incident.requiredResources = estimation.requiredResources;
    incident.requiredEquipment = estimation.requiredEquipment;
    incident.requiredSkills = estimation.requiredSkills;
    incident.resourceShortages = estimation.resourceShortages;
    incident.volunteerRequirement = estimation.volunteerRequirement;
    incident.suggestedVolunteers = estimation.suggestedVolunteers;
    incident.suggestedVolunteerId = estimation.suggestedVolunteerId;

    return estimation;
};

const dedupeStrings = (values = []) => {
    const seen = new Set();
    const out = [];
    for (const val of values) {
        const cleaned = val.trim().toLowerCase();
        if (cleaned && !seen.has(cleaned)) {
            seen.add(cleaned);
            out.push(cleaned);
        }
    }
    return out;
};

export const listIncidents = async ({ user, query }) => {
    const orgIds = assertAuthorizedOrgIds(user);

    const match = {
        orgId: { $in: orgIds },
    };

    if (query.status) {
        match.status = query.status;
    }
    if (query.urgency) {
        match.urgency = query.urgency;
    }
    if (query.category) {
        match.type = query.category;
    }
    if (query.dateFrom || query.dateTo) {
        match.createdAt = {};
        if (query.dateFrom) {
            match.createdAt.$gte = new Date(query.dateFrom);
        }
        if (query.dateTo) {
            match.createdAt.$lte = new Date(query.dateTo);
        }
    }
    if (query.search) {
        const regex = new RegExp(escapeRegex(query.search), 'i');
        match.$or = [
            { summary: regex },
            { description: regex },
            { locationText: regex },
        ];
    }

    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;
    const sortDir = query.sortOrder === 'asc' ? 1 : -1;

    const totalPromise = Incident.countDocuments(match);
    const itemsPromise =
        query.sortBy === 'urgency'
            ? Incident.aggregate([
                  { $match: match },
                  {
                      $addFields: {
                          urgencyRank: {
                              $switch: {
                                  branches: [
                                      {
                                          case: { $eq: ['$urgency', 'critical'] },
                                          then: 4,
                                      },
                                      {
                                          case: { $eq: ['$urgency', 'high'] },
                                          then: 3,
                                      },
                                      {
                                          case: { $eq: ['$urgency', 'medium'] },
                                          then: 2,
                                      },
                                      {
                                          case: { $eq: ['$urgency', 'low'] },
                                          then: 1,
                                      },
                                  ],
                                  default: 0,
                              },
                          },
                      },
                  },
                  { $sort: { urgencyRank: sortDir, createdAt: -1, _id: -1 } },
                  { $skip: skip },
                  { $limit: limit },
                  { $project: LIST_PROJECTION },
              ])
            : Incident.find(match)
                  .select(LIST_PROJECTION)
                  .sort({ createdAt: sortDir, _id: sortDir })
                  .skip(skip)
                  .limit(limit)
                  .lean();

    const [total, items] = await Promise.all([totalPromise, itemsPromise]);

    return {
        incidents: items.map(formatIncidentListItem),
        pagination: {
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
        },
    };
};

export const getIncidentById = async ({ incidentId, user }) => {
    const orgIds = assertAuthorizedOrgIds(user);
    const incident = await findAuthorizedIncident({ incidentId, orgIds });
    return loadIncidentDetailsContext(incident);
};

export const updateIncident = async ({
    incidentId,
    user,
    payload,
    requestContext = {},
}) => {
    const orgIds = assertAuthorizedOrgIds(user);
    const incident = await findAuthorizedIncident({ incidentId, orgIds });

    if (TERMINAL_INCIDENT_STATUSES.has(incident.status)) {
        throw new IncidentError(
            `Cannot update incident with terminal status '${incident.status}'`,
            409
        );
    }

    let shouldRecalculate = false;
    const previousUrgency = incident.urgency;
    const beforeSnapshot = {};
    const afterSnapshot = {};

    const nextSummary = payload.summary ?? payload.title;
    if (nextSummary !== undefined && nextSummary !== incident.summary) {
        beforeSnapshot.summary = incident.summary;
        incident.summary = nextSummary;
        afterSnapshot.summary = incident.summary;
    }

    if (
        payload.description !== undefined &&
        payload.description !== incident.description
    ) {
        beforeSnapshot.description = incident.description;
        incident.description = payload.description;
        afterSnapshot.description = incident.description;
    }

    const nextType = payload.category ?? payload.type;
    if (nextType !== undefined && nextType !== incident.type) {
        beforeSnapshot.type = incident.type;
        incident.type = nextType;
        afterSnapshot.type = incident.type;
    }

    if (payload.urgency !== undefined && payload.urgency !== incident.urgency) {
        beforeSnapshot.urgency = incident.urgency;
        incident.urgency = payload.urgency;
        afterSnapshot.urgency = incident.urgency;
        shouldRecalculate = true;
    }

    if (payload.requiredSkills !== undefined) {
        beforeSnapshot.requiredSkills = [...(incident.requiredSkills || [])];
        incident.requiredSkills = dedupeStrings(payload.requiredSkills);
        afterSnapshot.requiredSkills = [...incident.requiredSkills];
        shouldRecalculate = true;
    }

    if (payload.requiredEquipment !== undefined) {
        beforeSnapshot.requiredEquipment = [
            ...(incident.requiredEquipment || []),
        ];
        incident.requiredEquipment = dedupeStrings(payload.requiredEquipment);
        afterSnapshot.requiredEquipment = [...incident.requiredEquipment];
        shouldRecalculate = true;
    }

    if (
        payload.locationText !== undefined &&
        payload.locationText !== incident.locationText
    ) {
        beforeSnapshot.locationText = incident.locationText;
        incident.locationText = payload.locationText;
        afterSnapshot.locationText = incident.locationText;
    }

    if (payload.location !== undefined) {
        beforeSnapshot.location = incident.location?.coordinates || null;
        const coords = Array.isArray(payload.location.coordinates)
            ? payload.location.coordinates
            : [payload.location.longitude, payload.location.latitude];

        incident.location = {
            type: 'Point',
            coordinates: coords,
        };
        incident.locationSource = 'manual';
        incident.locationConfidence = 'high';
        incident.needsLocationReview = false;
        afterSnapshot.location = coords;
        shouldRecalculate = true;
    }

    for (const metricField of ['affectedCount', 'trappedCount', 'injuredCount']) {
        if (payload[metricField] !== undefined) {
            beforeSnapshot[metricField] = {
                reported: incident[metricField]?.reported ?? null,
                verified: incident[metricField]?.verified ?? null,
            };
            incident[metricField] = {
                reported:
                    typeof incident[metricField]?.reported === 'number'
                        ? incident[metricField].reported
                        : null,
                verified: payload[metricField].verified,
            };
            afterSnapshot[metricField] = {
                reported: incident[metricField].reported,
                verified: incident[metricField].verified,
            };
            shouldRecalculate = true;
        }
    }

    if (
        payload.affectedCount !== undefined ||
        payload.trappedCount !== undefined
    ) {
        const effectiveAffected =
            incident.affectedCount?.verified ??
            incident.affectedCount?.reported ??
            0;
        const effectiveTrapped =
            incident.trappedCount?.verified ??
            incident.trappedCount?.reported ??
            0;
        incident.peopleCount = Math.max(1, effectiveAffected, effectiveTrapped);
    }

    if (payload.requiredResources !== undefined) {
        beforeSnapshot.requiredResources = (
            incident.requiredResources || []
        ).map((r) => ({
            resource: r.resource,
            quantity: r.quantity,
            unit: r.unit,
        }));
        const resourceMap = new Map();
        for (const item of payload.requiredResources) {
            const normalized =
                normalizeResourceName(item.resource) ||
                item.resource.trim().toLowerCase().replace(/\s+/g, '_');
            resourceMap.set(normalized, {
                resource: normalized,
                quantity: item.quantity,
                unit: item.unit || 'units',
                priority: item.priority || incident.urgency,
                source: 'manual',
            });
        }
        incident.requiredResources = Array.from(resourceMap.values());
        afterSnapshot.requiredResources = incident.requiredResources.map(
            (r) => ({
                resource: r.resource,
                quantity: r.quantity,
                unit: r.unit,
            })
        );
        shouldRecalculate = true;
    }

    if (shouldRecalculate) {
        const prevStatus = incident.status;
        const estimation = await recomputeResourceAndVolunteerState(incident);
        incident.status = estimation.status;
        if (prevStatus !== incident.status) {
            beforeSnapshot.status = prevStatus;
            afterSnapshot.status = incident.status;
        }
    }

    await incident.save();

    await createAuditLog(
        {
            orgId: incident.orgId,
            actorId: user._id,
            actorRole: user.role,
            actorType: 'user',
            action: AUDIT_ACTIONS.INCIDENT_UPDATED,
            entityType: 'incident',
            entityId: incident._id,
            description: `Updated incident ${incident._id}`,
            changes: {
                before: beforeSnapshot,
                after: afterSnapshot,
            },
            requestContext,
        },
        { critical: true }
    );

    const escalated =
        (URGENCY_RANK[incident.urgency] || 0) >
        (URGENCY_RANK[previousUrgency] || 0);

    await notifyIncidentEvent({
        orgId: incident.orgId,
        incident,
        type: escalated ? 'INCIDENT_URGENCY_ESCALATED' : 'INCIDENT_UPDATED',
        actorId: user._id,
        title: escalated
            ? 'Incident urgency escalated'
            : 'Incident details updated',
        message: escalated
            ? `${incident.summary} escalated from ${previousUrgency} to ${incident.urgency}.`
            : `${incident.summary} details were updated by a coordinator.`,
        priority: escalated
            ? incident.urgency === 'critical'
                ? 'critical'
                : 'high'
            : null,
        metadata: escalated
            ? { previousUrgency, newUrgency: incident.urgency }
            : {},
    });

    return loadIncidentDetailsContext(incident);
};

export const reviewIncident = async ({
    incidentId,
    user,
    payload,
    requestContext = {},
}) => {
    const orgIds = assertAuthorizedOrgIds(user);
    const incident = await findAuthorizedIncident({ incidentId, orgIds });

    if (TERMINAL_INCIDENT_STATUSES.has(incident.status)) {
        throw new IncidentError(
            `Cannot review incident in terminal status '${incident.status}'`,
            409
        );
    }

    const normalizedReviewStatus =
        payload.reviewStatus === 'reviewed' ? 'approved' : payload.reviewStatus;
    const reason = payload.reason || null;
    const previousReviewStatus = incident.reviewStatus;

    if (normalizedReviewStatus === 'rejected') {
        const activeAssignments = await Assignment.countDocuments({
            incidentId: incident._id,
            orgId: incident.orgId,
            status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
        });
        if (activeAssignments > 0) {
            throw new IncidentError(
                'Cannot reject incident while active or pending assignments exist',
                409
            );
        }
    }

    const now = new Date();
    const previousStatus = incident.status;

    incident.reviewStatus = normalizedReviewStatus;
    incident.reviewedBy = user._id;
    incident.reviewedAt = now;
    incident.reviewReason = reason;
    incident.reviewHistory.push({
        reviewStatus: normalizedReviewStatus,
        reviewedBy: user._id,
        reviewedAt: now,
        reason,
    });

    if (normalizedReviewStatus === 'rejected') {
        incident.status = 'rejected';
        incident.lastStatusChangedBy = user._id;
        incident.lastStatusChangedAt = now;
        incident.lastStatusChangeReason = reason;
        incident.statusHistory.push({
            fromStatus: previousStatus,
            toStatus: 'rejected',
            changedBy: user._id,
            changedAt: now,
            reason,
        });
    } else if (
        normalizedReviewStatus === 'approved' &&
        incident.status === 'pending_review'
    ) {
        incident.status = 'open';
        const estimation = await recomputeResourceAndVolunteerState(incident);
        incident.status = estimation.status;
        if (incident.status !== previousStatus) {
            const transitionReason = reason || 'Incident approved during review';
            incident.lastStatusChangedBy = user._id;
            incident.lastStatusChangedAt = now;
            incident.lastStatusChangeReason = transitionReason;
            incident.statusHistory.push({
                fromStatus: previousStatus,
                toStatus: incident.status,
                changedBy: user._id,
                changedAt: now,
                reason: transitionReason,
            });
        }
    } else if (
        normalizedReviewStatus === 'needs_more_info' &&
        (incident.status === 'open' || incident.status === 'awaiting_volunteer')
    ) {
        const transitionReason = reason || 'Coordinator requested more information';
        incident.status = 'pending_review';
        incident.lastStatusChangedBy = user._id;
        incident.lastStatusChangedAt = now;
        incident.lastStatusChangeReason = transitionReason;
        incident.statusHistory.push({
            fromStatus: previousStatus,
            toStatus: 'pending_review',
            changedBy: user._id,
            changedAt: now,
            reason: transitionReason,
        });
    }

    await incident.save();

    const auditReviewAction =
        normalizedReviewStatus === 'approved'
            ? AUDIT_ACTIONS.INCIDENT_APPROVED
            : normalizedReviewStatus === 'rejected'
              ? AUDIT_ACTIONS.INCIDENT_REJECTED
              : AUDIT_ACTIONS.INCIDENT_MARKED_NEEDS_INFO;

    await createAuditLog(
        {
            orgId: incident.orgId,
            actorId: user._id,
            actorRole: user.role,
            actorType: 'user',
            action: auditReviewAction,
            entityType: 'incident',
            entityId: incident._id,
            description: `Reviewed incident ${incident._id} as '${normalizedReviewStatus}'`,
            changes: {
                before: {
                    reviewStatus: previousReviewStatus,
                    status: previousStatus,
                },
                after: {
                    reviewStatus: incident.reviewStatus,
                    status: incident.status,
                    reviewReason: reason,
                },
            },
            requestContext,
        },
        { critical: true }
    );

    const reviewNotifType =
        normalizedReviewStatus === 'approved'
            ? 'INCIDENT_APPROVED'
            : normalizedReviewStatus === 'rejected'
              ? 'INCIDENT_REJECTED'
              : 'INCIDENT_REQUIRES_REVIEW';

    const reviewNotifTitle =
        normalizedReviewStatus === 'approved'
            ? 'Incident approved'
            : normalizedReviewStatus === 'rejected'
              ? 'Incident rejected'
              : 'Incident requires more information';

    await notifyIncidentEvent({
        orgId: incident.orgId,
        incident,
        type: reviewNotifType,
        actorId: user._id,
        title: reviewNotifTitle,
        message: `${incident.summary} was marked '${normalizedReviewStatus}'.`,
        priority: normalizedReviewStatus === 'rejected' ? 'normal' : null,
        metadata: {
            reviewStatus: normalizedReviewStatus,
            ...(reason ? { reason } : {}),
        },
    });

    if (normalizedReviewStatus === 'approved') {
        await emitVictimIncidentUpdate({
            incidentId: incident._id,
            orgId: incident.orgId,
            type: 'processing',
            stage: 'coordinator_reviewed',
            text: 'Coordinator approved response.',
        });
    }

    return loadIncidentDetailsContext(incident);
};

const assertNoCircularDuplicateChain = async ({
    sourceIncidentId,
    canonicalIncident,
    orgId,
}) => {
    const visited = new Set([sourceIncidentId.toString()]);
    let cursor = canonicalIncident;
    let depth = 0;

    while (cursor && depth < 25) {
        const currentId = cursor._id.toString();
        if (visited.has(currentId)) {
            throw new IncidentError('Circular duplicate reference detected', 409);
        }
        visited.add(currentId);

        if (!cursor.duplicateOf) {
            break;
        }

        cursor = await Incident.findOne({
            _id: cursor.duplicateOf,
            orgId,
        })
            .select('_id duplicateOf')
            .lean();
        depth += 1;
    }

    if (depth >= 25) {
        throw new IncidentError('Duplicate reference chain depth exceeded', 409);
    }
};

export const resolveDuplicateIncident = async ({
    incidentId,
    user,
    payload,
    requestContext = {},
}) => {
    const orgIds = assertAuthorizedOrgIds(user);
    const incident = await findAuthorizedIncident({ incidentId, orgIds });

    const currentResolutionStatus =
        incident.duplicateResolution?.status || 'unresolved';
    if (
        incident.duplicateOf ||
        currentResolutionStatus === 'confirmed_duplicate' ||
        currentResolutionStatus === 'marked_separate'
    ) {
        throw new IncidentError(
            'Duplicate resolution has already been completed for this incident',
            409
        );
    }

    if (TERMINAL_INCIDENT_STATUSES.has(incident.status)) {
        throw new IncidentError(
            `Cannot resolve duplicates for incident in terminal status '${incident.status}'`,
            409
        );
    }

    const now = new Date();
    const reason = payload.reason || null;

    if (payload.decision === 'separate') {
        const nextReviewStatus =
            incident.reviewStatus === 'possible_duplicate'
                ? incident.needsLocationReview
                    ? 'needs_location_review'
                    : 'approved'
                : incident.reviewStatus;

        const updated = await Incident.findOneAndUpdate(
            {
                _id: incident._id,
                orgId: incident.orgId,
                duplicateOf: null,
                status: { $nin: ['closed', 'rejected'] },
                $or: [
                    { 'duplicateResolution.status': 'unresolved' },
                    { 'duplicateResolution.status': { $exists: false } },
                    { duplicateResolution: null },
                ],
            },
            {
                $set: {
                    reviewStatus: nextReviewStatus,
                    duplicateResolution: {
                        status: 'marked_separate',
                        canonicalIncidentId:
                            incident.duplicateCandidateId || null,
                        resolvedBy: user._id,
                        resolvedAt: now,
                        reason,
                    },
                },
            },
            { returnDocument: 'after', runValidators: true }
        );

        if (!updated) {
            throw new IncidentError(
                'Duplicate resolution conflicted with a concurrent update',
                409
            );
        }

        await notifyIncidentEvent({
            orgId: updated.orgId,
            incident: updated,
            type: 'INCIDENT_UPDATED',
            actorId: user._id,
            title: 'Possible duplicate marked separate',
            message: `${updated.summary} was confirmed as a separate incident.`,
            idempotencyKeyPrefix: `inc:${updated._id}:dup-separate`,
        });

        await createAuditLog(
            {
                orgId: updated.orgId,
                actorId: user._id,
                actorRole: user.role,
                actorType: 'user',
                action: AUDIT_ACTIONS.INCIDENT_MARKED_SEPARATE,
                entityType: 'incident',
                entityId: updated._id,
                description: `Marked incident ${updated._id} as separate`,
                changes: {
                    before: {
                        reviewStatus: incident.reviewStatus,
                        duplicateResolutionStatus: currentResolutionStatus,
                    },
                    after: {
                        reviewStatus: updated.reviewStatus,
                        duplicateResolutionStatus: 'marked_separate',
                        reason,
                    },
                },
                requestContext,
            },
            { critical: true }
        );

        return loadIncidentDetailsContext(updated);
    }

    // Confirm duplicate and link to canonical incident
    const canonicalId = payload.canonicalIncidentId;
    if (incident._id.toString() === canonicalId.toString()) {
        throw new IncidentError(
            'An incident cannot be linked as a duplicate of itself',
            400
        );
    }

    const canonicalIncident = await findAuthorizedIncident({
        incidentId: canonicalId,
        orgIds,
    });

    if (canonicalIncident.orgId.toString() !== incident.orgId.toString()) {
        throw new IncidentError(
            'Forbidden: cannot link duplicate incidents across different organizations',
            403
        );
    }

    if (
        canonicalIncident.status === 'rejected' ||
        canonicalIncident.duplicateOf ||
        canonicalIncident.duplicateResolution?.status === 'confirmed_duplicate'
    ) {
        throw new IncidentError(
            'Target canonical incident is rejected or already marked as a duplicate',
            409
        );
    }

    await assertNoCircularDuplicateChain({
        sourceIncidentId: incident._id,
        canonicalIncident,
        orgId: incident.orgId,
    });

    const childDuplicateCount = await Incident.countDocuments({
        orgId: incident.orgId,
        duplicateOf: incident._id,
    });
    if (childDuplicateCount > 0) {
        throw new IncidentError(
            'Cannot mark an incident as a duplicate while other incidents point to it as canonical',
            409
        );
    }

    const activeAssignments = await Assignment.countDocuments({
        incidentId: incident._id,
        orgId: incident.orgId,
        status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
    });
    if (activeAssignments > 0) {
        throw new IncidentError(
            'Cannot mark incident as duplicate while active or pending assignments exist',
            409
        );
    }

    const statusReason =
        reason || `Confirmed duplicate of incident ${canonicalIncident._id}`;

    const updated = await Incident.findOneAndUpdate(
        {
            _id: incident._id,
            orgId: incident.orgId,
            duplicateOf: null,
            status: { $nin: ['closed', 'rejected'] },
            $or: [
                { 'duplicateResolution.status': 'unresolved' },
                { 'duplicateResolution.status': { $exists: false } },
                { duplicateResolution: null },
            ],
        },
        {
            $set: {
                duplicateOf: canonicalIncident._id,
                duplicateResolution: {
                    status: 'confirmed_duplicate',
                    canonicalIncidentId: canonicalIncident._id,
                    resolvedBy: user._id,
                    resolvedAt: now,
                    reason,
                },
                status: 'closed',
                lastStatusChangedBy: user._id,
                lastStatusChangedAt: now,
                lastStatusChangeReason: statusReason,
            },
            $push: {
                statusHistory: {
                    fromStatus: incident.status,
                    toStatus: 'closed',
                    changedBy: user._id,
                    changedAt: now,
                    reason: statusReason,
                },
            },
        },
        { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
        throw new IncidentError(
            'Duplicate resolution conflicted with a concurrent update',
            409
        );
    }

    await notifyIncidentEvent({
        orgId: updated.orgId,
        incident: updated,
        type: 'INCIDENT_CLOSED',
        actorId: user._id,
        title: 'Duplicate incident closed',
        message: `${updated.summary} was confirmed as a duplicate and closed.`,
        priority: 'normal',
        metadata: {
            canonicalIncidentId: canonicalIncident._id.toString(),
        },
        idempotencyKeyPrefix: `inc:${updated._id}:dup-closed`,
    });

    await createAuditLog(
        {
            orgId: updated.orgId,
            actorId: user._id,
            actorRole: user.role,
            actorType: 'user',
            action: AUDIT_ACTIONS.INCIDENT_DUPLICATE_CONFIRMED,
            entityType: 'incident',
            entityId: updated._id,
            description: `Confirmed incident ${updated._id} as duplicate of ${canonicalIncident._id}`,
            changes: {
                before: {
                    status: incident.status,
                    duplicateOf: incident.duplicateOf || null,
                    duplicateResolutionStatus: currentResolutionStatus,
                },
                after: {
                    status: updated.status,
                    duplicateOf: canonicalIncident._id.toString(),
                    duplicateResolutionStatus: 'confirmed_duplicate',
                    reason,
                },
            },
            requestContext,
        },
        { critical: true }
    );

    return loadIncidentDetailsContext(updated);
};

export const updateIncidentStatus = async ({
    incidentId,
    user,
    payload,
    requestContext = {},
}) => {
    const orgIds = assertAuthorizedOrgIds(user);
    const incident = await findAuthorizedIncident({ incidentId, orgIds });

    const currentStatus = incident.status;
    const targetStatus = payload.status;
    const reason = payload.reason || null;

    if (currentStatus === targetStatus) {
        throw new IncidentError(
            `Incident is already in '${targetStatus}' status`,
            409
        );
    }

    const allowedTargets = ALLOWED_INCIDENT_TRANSITIONS[currentStatus];
    if (!allowedTargets || !allowedTargets.has(targetStatus)) {
        throw new IncidentError(
            `Invalid incident status transition: '${currentStatus}' -> '${targetStatus}'`,
            409
        );
    }

    if (
        targetStatus === 'closed' ||
        targetStatus === 'resolved' ||
        targetStatus === 'rejected'
    ) {
        const activeAssignments = await Assignment.countDocuments({
            incidentId: incident._id,
            orgId: incident.orgId,
            status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
        });

        if (activeAssignments > 0) {
            throw new IncidentError(
                `Cannot transition incident to '${targetStatus}' while ${activeAssignments} active or pending assignment(s) exist`,
                409
            );
        }
    }

    if (targetStatus === 'closed' || targetStatus === 'resolved') {
        const { resourceShortages } = evaluateIncidentResources({ incident });
        const unfulfilled = resourceShortages.filter((item) => item.remaining > 0);
        if (unfulfilled.length > 0) {
            throw new IncidentError(
                `Cannot transition incident to '${targetStatus}' with unfulfilled resource requirements`,
                409
            );
        }
    }

    if (targetStatus === 'dispatched') {
        const activeDispatched = await Assignment.countDocuments({
            incidentId: incident._id,
            orgId: incident.orgId,
            status: { $in: ['accepted', 'in_progress'] },
        });
        if (activeDispatched === 0) {
            throw new IncidentError(
                "Cannot mark incident as 'dispatched' without an accepted or in-progress assignment",
                409
            );
        }
    }

    const now = new Date();
    const setFields = {
        status: targetStatus,
        lastStatusChangedBy: user._id,
        lastStatusChangedAt: now,
        lastStatusChangeReason: reason,
    };

    const pushFields = {
        statusHistory: {
            fromStatus: currentStatus,
            toStatus: targetStatus,
            changedBy: user._id,
            changedAt: now,
            reason,
        },
    };

    if (targetStatus === 'rejected') {
        setFields.reviewStatus = 'rejected';
        setFields.reviewedBy = user._id;
        setFields.reviewedAt = now;
        setFields.reviewReason = reason;
        pushFields.reviewHistory = {
            reviewStatus: 'rejected',
            reviewedBy: user._id,
            reviewedAt: now,
            reason,
        };
    }

    if (
        targetStatus === 'open' ||
        targetStatus === 'active' ||
        targetStatus === 'awaiting_volunteer'
    ) {
        const estimation = await recomputeResourceAndVolunteerState(incident);
        setFields.requiredResources = estimation.requiredResources;
        setFields.requiredEquipment = estimation.requiredEquipment;
        setFields.requiredSkills = estimation.requiredSkills;
        setFields.resourceShortages = estimation.resourceShortages;
        setFields.volunteerRequirement = estimation.volunteerRequirement;
        setFields.suggestedVolunteers = estimation.suggestedVolunteers;
        setFields.suggestedVolunteerId = estimation.suggestedVolunteerId;
    }

    const updated = await Incident.findOneAndUpdate(
        {
            _id: incident._id,
            orgId: incident.orgId,
            status: currentStatus,
        },
        {
            $set: setFields,
            $push: pushFields,
        },
        { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
        throw new IncidentError(
            'Incident status changed concurrently; cannot apply transition',
            409
        );
    }

    const statusNotifType =
        targetStatus === 'resolved'
            ? 'INCIDENT_RESOLVED'
            : targetStatus === 'closed'
              ? 'INCIDENT_CLOSED'
              : targetStatus === 'rejected'
                ? 'INCIDENT_REJECTED'
                : 'INCIDENT_UPDATED';

    await notifyIncidentEvent({
        orgId: updated.orgId,
        incident: updated,
        type: statusNotifType,
        actorId: user._id,
        title: `Incident ${targetStatus.replace('_', ' ')}`,
        message: `${updated.summary} transitioned from '${currentStatus}' to '${targetStatus}'.`,
        priority:
            targetStatus === 'closed' || targetStatus === 'resolved'
                ? 'normal'
                : null,
        metadata: {
            fromStatus: currentStatus,
            toStatus: targetStatus,
            ...(reason ? { reason } : {}),
        },
    });

    if (targetStatus === 'resolved') {
        await emitVictimIncidentUpdate({
            incidentId: updated._id,
            orgId: updated.orgId,
            type: 'resolved',
            stage: 'incident_resolved',
            text: 'Incident marked as resolved by Coordinator.',
            etaMinutes: 0,
        });
    }

    await createAuditLog(
        {
            orgId: updated.orgId,
            actorId: user._id,
            actorRole: user.role,
            actorType: 'user',
            action:
                targetStatus === 'closed'
                    ? AUDIT_ACTIONS.INCIDENT_CLOSED
                    : AUDIT_ACTIONS.INCIDENT_STATUS_CHANGED,
            entityType: 'incident',
            entityId: updated._id,
            description: `Incident ${updated._id} status changed from '${currentStatus}' to '${targetStatus}'`,
            changes: {
                before: { status: currentStatus },
                after: { status: targetStatus, reason },
            },
            requestContext,
        },
        { critical: true }
    );

    return loadIncidentDetailsContext(updated);
};
