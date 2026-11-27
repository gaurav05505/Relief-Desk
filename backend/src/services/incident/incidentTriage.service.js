import crypto from 'crypto';
import Incident from '../../models/Incident.model.js';
import Message from '../../models/Message.model.js';
import redisConnection from '../../config/redis.config.js';
import { detectDuplicateIncident } from '../ai/duplicateDetector.ai.js';
import {
    estimateVolunteerRequirements,
    findEligibleOrgVolunteers,
} from './volunteerEstimation.service.js';
import { notifyIncidentEvent } from '../notification/notificationDispatch.service.js';
import { AUDIT_ACTIONS } from '../../models/AuditLog.model.js';
import { createAuditLogs } from '../audit/auditLog.service.js';

export const DUPLICATE_SEARCH_RADIUS_METERS = 600;
const VOLUNTEER_SEARCH_RADIUS_METERS = 25000;
const ACTIVE_INCIDENT_STATUSES = [
    'open',
    'active',
    'pending_review',
    'awaiting_volunteer',
    'dispatched',
];

const URGENCY_RANK = {
    low: 1,
    medium: 2,
    high: 3,
    critical: 4,
};

const pickHigherUrgency = (a = 'medium', b = 'medium') =>
    (URGENCY_RANK[b] || 0) > (URGENCY_RANK[a] || 0) ? b : a;

const mapConfidenceLevel = (score) => {
    if (typeof score !== 'number') return 'medium';
    if (score >= 0.8) return 'high';
    if (score >= 0.5) return 'medium';
    return 'low';
};

const mergePositiveMax = (existing = 0, incoming = null) => {
    const safeExisting = typeof existing === 'number' && existing >= 0 ? existing : 0;
    const safeIncoming = typeof incoming === 'number' && incoming >= 0 ? incoming : 0;
    return Math.max(safeExisting, safeIncoming);
};

const withOrgTriageLock = async (orgId, fn, lockClient = redisConnection) => {
    if (!lockClient || lockClient.status !== 'ready') {
        return fn();
    }

    const lockKey = `lock:incident-triage:${orgId.toString()}`;
    const lockToken = crypto.randomBytes(16).toString('hex');
    const ttlMs = 20000;
    const maxWaitMs = 15000;
    const deadline = Date.now() + maxWaitMs;
    let acquired = false;

    while (Date.now() < deadline) {
        const res = await lockClient.set(lockKey, lockToken, 'PX', ttlMs, 'NX');
        if (res === 'OK') {
            acquired = true;
            break;
        }
        await new Promise((r) => setTimeout(r, 100));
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

export const findNearbyActiveIncidents = async ({
    orgId,
    coordinates,
    radiusMeters = DUPLICATE_SEARCH_RADIUS_METERS,
    limit = 10,
}) => {
    if (!Array.isArray(coordinates) || coordinates.length !== 2) {
        return [];
    }

    return Incident.aggregate([
        {
            $geoNear: {
                near: {
                    type: 'Point',
                    coordinates,
                },
                distanceField: 'distanceMeters',
                maxDistance: radiusMeters,
                spherical: true,
                query: {
                    orgId,
                    status: { $in: ACTIVE_INCIDENT_STATUSES },
                    'location.coordinates': { $exists: true },
                },
            },
        },
        { $limit: limit },
    ]);
};

const computeResourceFields = async ({
    incidentData,
    urgentNeeds,
    orgId,
    coordinates,
    declinedVolunteerIds = [],
}) => {
    const eligibleVolunteers = await findEligibleOrgVolunteers({
        orgId,
        coordinates,
        declinedVolunteerIds,
        radiusMeters: VOLUNTEER_SEARCH_RADIUS_METERS,
    });

    const estimation = estimateVolunteerRequirements({
        incident: incidentData,
        urgentNeeds,
        availableVolunteers: eligibleVolunteers,
        declinedVolunteerIds,
    });

    return {
        requiredResources: estimation.requiredResources,
        requiredEquipment: estimation.requiredEquipment,
        requiredSkills: estimation.requiredSkills,
        resourceShortages: estimation.resourceShortages,
        volunteerRequirement: estimation.volunteerRequirement,
        suggestedVolunteers: estimation.suggestedVolunteers,
        suggestedVolunteerId: estimation.suggestedVolunteerId,
    };
};

const buildNewIncidentPayload = async ({
    message,
    extractedData,
    locationResult,
    needsLocationReview = false,
}) => {
    const affectedReported =
        typeof extractedData.number_of_people === 'number'
            ? extractedData.number_of_people
            : 0;
    const trappedReported =
        typeof extractedData.trapped === 'number' ? extractedData.trapped : 0;
    const injuredReported =
        typeof extractedData.injuries === 'number' ? extractedData.injuries : 0;

    const baseIncidentData = {
        orgId: message.orgId,
        type: extractedData.category,
        urgency: extractedData.urgency,
        peopleCount: Math.max(1, affectedReported, trappedReported),
        affectedCount: { reported: affectedReported, verified: null },
        trappedCount: { reported: trappedReported, verified: null },
        injuredCount: { reported: injuredReported, verified: null },
        rescuedCount: 0,
        description: extractedData.situation,
        summary: extractedData.summary,
        additionalInfo: extractedData.additional_info
            ? [extractedData.additional_info]
            : [],
        locationText: locationResult.locationText || '',
        needsLocationReview,
        locationConfidence: locationResult.locationConfidence || 'none',
        locationSource: locationResult.locationSource || 'none',
        reportIds: [message._id],
        reportCount: 1,
        confidenceLevel: mapConfidenceLevel(extractedData.confidence),
        status: needsLocationReview ? 'pending_review' : 'open',
        reviewStatus: needsLocationReview
            ? 'needs_location_review'
            : extractedData.confidence >= 0.7
              ? 'approved'
              : 'pending_review',
    };

    if (locationResult.hasReliableCoordinates && locationResult.coordinates) {
        baseIncidentData.location = {
            type: 'Point',
            coordinates: locationResult.coordinates,
        };
    }

    const resourceFields = await computeResourceFields({
        incidentData: baseIncidentData,
        urgentNeeds: extractedData.urgent_needs || [],
        orgId: message.orgId,
        coordinates: locationResult.coordinates,
    });

    return {
        ...baseIncidentData,
        ...resourceFields,
    };
};

const mergeDuplicateIncident = async ({
    existingIncidentId,
    message,
    extractedData,
}) => {
    const existing = await Incident.findOne({
        _id: existingIncidentId,
        orgId: message.orgId,
    });

    if (!existing) {
        throw new Error('Matched duplicate incident not found');
    }

    const alreadyLinked = (existing.reportIds || []).some(
        (id) => id.toString() === message._id.toString()
    );

    if (alreadyLinked) {
        return existing;
    }

    const mergedAffectedReported = mergePositiveMax(
        existing.affectedCount?.reported,
        extractedData.number_of_people
    );
    const mergedTrappedReported = mergePositiveMax(
        existing.trappedCount?.reported,
        extractedData.trapped
    );
    const mergedInjuredReported = mergePositiveMax(
        existing.injuredCount?.reported,
        extractedData.injuries
    );
    const mergedUrgency = pickHigherUrgency(existing.urgency, extractedData.urgency);

    const additionalInfoSet = new Set(existing.additionalInfo || []);
    if (extractedData.additional_info) {
        additionalInfoSet.add(extractedData.additional_info);
    }

    const updatedInput = {
        ...existing.toObject(),
        urgency: mergedUrgency,
        affectedCount: {
            reported: mergedAffectedReported,
            verified: existing.affectedCount?.verified ?? null,
        },
        trappedCount: {
            reported: mergedTrappedReported,
            verified: existing.trappedCount?.verified ?? null,
        },
        injuredCount: {
            reported: mergedInjuredReported,
            verified: existing.injuredCount?.verified ?? null,
        },
    };

    const resourceFields = await computeResourceFields({
        incidentData: updatedInput,
        urgentNeeds: extractedData.urgent_needs || [],
        orgId: message.orgId,
        coordinates: existing.location?.coordinates || null,
        declinedVolunteerIds: existing.declinedVolunteerIds || [],
    });

    const updated = await Incident.findOneAndUpdate(
        {
            _id: existing._id,
            orgId: message.orgId,
            reportIds: { $ne: message._id },
        },
        {
            $addToSet: { reportIds: message._id },
            $inc: { reportCount: 1 },
            $set: {
                urgency: mergedUrgency,
                peopleCount: Math.max(
                    existing.peopleCount || 1,
                    mergedAffectedReported,
                    mergedTrappedReported
                ),
                affectedCount: updatedInput.affectedCount,
                trappedCount: updatedInput.trappedCount,
                injuredCount: updatedInput.injuredCount,
                additionalInfo: Array.from(additionalInfoSet),
                ...resourceFields,
            },
        },
        { returnDocument: 'after', runValidators: true }
    );

    return updated || (await Incident.findById(existing._id));
};

export const triageEmergencyMessage = async ({
    message,
    extractedData,
    locationResult,
    duplicateDetectorFn = detectDuplicateIncident,
    lockClient = redisConnection,
    requestContext = {
        source: 'worker',
        requestId: message?._id ? `msg-${message._id}` : null,
    },
} = {}) => {
    // Idempotency guard: do not re-triage if already triaged
    if (message.incidentId || message.triageOutcome) {
        return {
            outcome: message.triageOutcome || 'NEW_INCIDENT',
            incidentId: message.incidentId || null,
            candidateIncidentId: message.candidateIncidentId || null,
            reason: message.triageReason || 'Already triaged',
        };
    }

    // Path 1: Missing or unreliable location -> route to location verification
    if (!locationResult?.hasReliableCoordinates) {
        const existingLinked = await Incident.findOne({
            orgId: message.orgId,
            reportIds: message._id,
        });

        const incident =
            existingLinked ||
            (await Incident.create(
                await buildNewIncidentPayload({
                    message,
                    extractedData,
                    locationResult,
                    needsLocationReview: true,
                })
            ));

        if (!existingLinked) {
            await notifyIncidentEvent({
                orgId: message.orgId,
                incident,
                type: 'INCIDENT_REQUIRES_REVIEW',
                title: 'New incident requires location review',
                message: `${incident.summary} needs location verification before dispatch.`,
                metadata: {
                    reason: locationResult?.reason || 'Location review required',
                    needsLocationReview: true,
                },
                idempotencyKeyPrefix: `inc:${incident._id}:triage-loc-review`,
            });

            await createAuditLogs(
                [
                    {
                        orgId: message.orgId,
                        actorId: null,
                        actorRole: 'system',
                        actorType: 'system',
                        action: AUDIT_ACTIONS.INCIDENT_CREATED_BY_AI,
                        entityType: 'incident',
                        entityId: incident._id,
                        description: `AI triage created incident ${incident._id} pending location review`,
                        changes: {
                            before: null,
                            after: {
                                type: incident.type,
                                urgency: incident.urgency,
                                status: incident.status,
                                reviewStatus: incident.reviewStatus,
                                needsLocationReview: true,
                            },
                        },
                        requestContext,
                        source: requestContext.source || 'worker',
                        metadata: { messageId: message._id.toString() },
                    },
                    {
                        orgId: message.orgId,
                        actorId: null,
                        actorRole: 'system',
                        actorType: 'system',
                        action: AUDIT_ACTIONS.INCIDENT_LOCATION_REQUIRES_REVIEW,
                        entityType: 'incident',
                        entityId: incident._id,
                        description: `Incident ${incident._id} flagged for coordinator location review`,
                        requestContext,
                        source: requestContext.source || 'worker',
                        metadata: {
                            messageId: message._id.toString(),
                            locationConfidence:
                                locationResult?.locationConfidence || 'none',
                        },
                    },
                ],
                { critical: false }
            );
        }

        return {
            outcome: 'NEEDS_LOCATION_REVIEW',
            incidentId: incident._id,
            candidateIncidentId: null,
            reason:
                locationResult?.reason ||
                'Location is missing or unreliable and requires verification',
            incident,
        };
    }

    // Path 2: Reliable coordinates -> org-locked geospatial + semantic deduplication
    return withOrgTriageLock(
        message.orgId,
        async () => {
            // Re-check idempotency inside lock (handles retries or duplicate jobs)
            const freshMessage = await Message.findById(message._id)
                .select('incidentId candidateIncidentId triageOutcome triageReason')
                .lean();

            if (freshMessage?.incidentId || freshMessage?.triageOutcome) {
                return {
                    outcome: freshMessage.triageOutcome || 'NEW_INCIDENT',
                    incidentId: freshMessage.incidentId || null,
                    candidateIncidentId: freshMessage.candidateIncidentId || null,
                    reason: freshMessage.triageReason || 'Already triaged',
                };
            }

            const existingReportIncident = await Incident.findOne({
                orgId: message.orgId,
                reportIds: message._id,
            });
            if (existingReportIncident) {
                return {
                    outcome: 'NEW_INCIDENT',
                    incidentId: existingReportIncident._id,
                    candidateIncidentId: null,
                    reason: 'Report already linked to incident',
                    incident: existingReportIncident,
                };
            }

            const candidates = await findNearbyActiveIncidents({
                orgId: message.orgId,
                coordinates: locationResult.coordinates,
                radiusMeters: DUPLICATE_SEARCH_RADIUS_METERS,
            });

            const detection = await duplicateDetectorFn({
                newReport: extractedData,
                locationResult,
                candidates,
            });

            if (detection.decision === 'DUPLICATE' && detection.matched_incident_id) {
                const updatedIncident = await mergeDuplicateIncident({
                    existingIncidentId: detection.matched_incident_id,
                    message,
                    extractedData,
                });

                return {
                    outcome: 'DUPLICATE',
                    incidentId: updatedIncident._id,
                    candidateIncidentId: null,
                    reason: detection.reason,
                    incident: updatedIncident,
                };
            }

            if (
                detection.decision === 'POSSIBLE_DUPLICATE' &&
                detection.matched_incident_id
            ) {
                await notifyIncidentEvent({
                    orgId: message.orgId,
                    incident: {
                        _id: detection.matched_incident_id,
                        type: extractedData.category,
                        urgency: extractedData.urgency,
                        status: 'pending_review',
                        reviewStatus: 'possible_duplicate',
                    },
                    type: 'INCIDENT_REQUIRES_REVIEW',
                    title: 'Possible duplicate report requires review',
                    message: `Incoming report may match existing incident (${detection.matched_incident_id}).`,
                    priority: 'high',
                    metadata: {
                        candidateIncidentId: detection.matched_incident_id,
                        messageId: message._id.toString(),
                        triageOutcome: 'POSSIBLE_DUPLICATE',
                    },
                    idempotencyKeyPrefix: `msg:${message._id}:possible-dup`,
                });

                await createAuditLogs(
                    [
                        {
                            orgId: message.orgId,
                            actorId: null,
                            actorRole: 'system',
                            actorType: 'system',
                            action: AUDIT_ACTIONS.POSSIBLE_DUPLICATE_DETECTED,
                            entityType: 'incident',
                            entityId: detection.matched_incident_id,
                            description: `AI duplicate detector flagged possible duplicate of incident ${detection.matched_incident_id}`,
                            requestContext,
                            source: requestContext.source || 'worker',
                            metadata: {
                                messageId: message._id.toString(),
                                candidateIncidentId:
                                    detection.matched_incident_id,
                            },
                        },
                    ],
                    { critical: false }
                );

                return {
                    outcome: 'POSSIBLE_DUPLICATE',
                    incidentId: null,
                    candidateIncidentId: detection.matched_incident_id,
                    reason: detection.reason,
                    incident: null,
                };
            }

            const createdIncident = await Incident.create(
                await buildNewIncidentPayload({
                    message,
                    extractedData,
                    locationResult,
                    needsLocationReview: false,
                })
            );

            const needsReview =
                createdIncident.reviewStatus === 'pending_review' ||
                createdIncident.status === 'pending_review';

            await notifyIncidentEvent({
                orgId: message.orgId,
                incident: createdIncident,
                type: needsReview ? 'INCIDENT_REQUIRES_REVIEW' : 'INCIDENT_CREATED',
                title: needsReview
                    ? 'New incident requires review'
                    : 'New incident created',
                message: `${createdIncident.summary} (${createdIncident.urgency} urgency).`,
                idempotencyKeyPrefix: `inc:${createdIncident._id}:triage-created`,
            });

            await createAuditLogs(
                [
                    {
                        orgId: message.orgId,
                        actorId: null,
                        actorRole: 'system',
                        actorType: 'system',
                        action: AUDIT_ACTIONS.INCIDENT_CREATED_BY_AI,
                        entityType: 'incident',
                        entityId: createdIncident._id,
                        description: `AI triage created incident ${createdIncident._id}`,
                        changes: {
                            before: null,
                            after: {
                                type: createdIncident.type,
                                urgency: createdIncident.urgency,
                                status: createdIncident.status,
                                reviewStatus: createdIncident.reviewStatus,
                            },
                        },
                        requestContext,
                        source: requestContext.source || 'worker',
                        metadata: {
                            messageId: message._id.toString(),
                        },
                    },
                ],
                { critical: false }
            );

            return {
                outcome: 'NEW_INCIDENT',
                incidentId: createdIncident._id,
                candidateIncidentId: null,
                reason: detection.reason,
                incident: createdIncident,
            };
        },
        lockClient
    );
};
