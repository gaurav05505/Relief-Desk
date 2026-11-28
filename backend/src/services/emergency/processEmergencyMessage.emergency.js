import mongoose from 'mongoose';
import MessageModel from '../../models/Message.model.js';
import OrganizationModel from '../../models/Organization.model.js';
import { extractEmergencyInfo } from '../ai/emergencyExtractor.ai.js';
import { resolveIncidentLocation } from '../location/geocodeLocation.service.js';
import { triageEmergencyMessage } from '../incident/incidentTriage.service.js';
import { notifyProcessingFailure } from '../notification/notificationDispatch.service.js';
import { AUDIT_ACTIONS } from '../../models/AuditLog.model.js';
import {
    createAuditLog,
    sanitizeAuditText,
} from '../audit/auditLog.service.js';
import {
    emitVictimStage,
    handleDemoMessageProcessed,
    isDemoSimulationRunningForOrg,
} from '../demo/simulation.service.js';

const parseExplicitCount = (text, terms) => {
    const numberWords = {
        one: 1,
        two: 2,
        three: 3,
        four: 4,
        five: 5,
        six: 6,
        seven: 7,
        eight: 8,
        nine: 9,
        ten: 10,
    };
    const termPattern = terms.join('|');
    const match = text.match(
        new RegExp(`\\b(\\d+|one|two|three|four|five|six|seven|eight|nine|ten)\\s+(?:people\\s+)?(?:${termPattern})\\b`, 'i')
    );
    if (!match) return null;
    const parsed = Number(match[1]);
    return Number.isFinite(parsed) ? parsed : numberWords[match[1].toLowerCase()] ?? null;
};

const buildDemoFallbackExtraction = (rawText, locationText) => {
    const text = rawText.trim();
    const lower = text.toLowerCase();
    const category = /flood|flooding|water rising|submerged/.test(lower)
        ? 'flood'
        : /fire|burning|smoke/.test(lower)
          ? 'fire'
          : /earthquake|earth shaking/.test(lower)
            ? 'earthquake'
            : /cyclone|hurricane|storm/.test(lower)
              ? 'cyclone'
              : /landslide|mudslide/.test(lower)
                ? 'landslide'
                : /crash|collision|accident/.test(lower)
                  ? 'accident'
                  : /injur|bleeding|pain|sick|medical|unconscious/.test(lower)
                    ? 'medical'
                    : 'other';
    const trapped = parseExplicitCount(lower, ['trapped', 'stuck', 'stranded']);
    const injuries = parseExplicitCount(lower, ['injured', 'injuries', 'wounded']);
    const numberOfPeople = parseExplicitCount(lower, ['people', 'persons', 'victims']);
    const urgentNeeds = [
        ['boat|raft', 'boat'],
        ['water|drinking water', 'drinking water'],
        ['food', 'food'],
        ['medical|first aid|medicine', 'medical aid'],
        ['shelter', 'shelter'],
        ['rescue|evacuat', 'rescue'],
    ]
        .filter(([pattern]) => new RegExp(pattern).test(lower))
        .map(([, need]) => need);
    const isCritical =
        trapped > 0 || /drown|life.threat|unconscious|immediate danger|critical/.test(lower);
    const mentioned = typeof locationText === 'string' && locationText.trim()
        ? locationText.trim()
        : null;

    return {
        situation: text.slice(0, 500),
        category,
        number_of_people: numberOfPeople,
        trapped,
        injuries,
        urgency: isCritical ? 'critical' : 'high',
        urgent_needs: [...new Set(urgentNeeds)],
        location: {
            mentioned,
            is_specific: Boolean(mentioned),
            latitude: null,
            longitude: null,
            location_confidence: mentioned ? 'low' : 'none',
        },
        additional_info: null,
        summary: text.slice(0, 300),
        confidence: 0.25,
    };
};

export const processEmergencyMessage = async (messageId, deps = {}) => {
    if (!mongoose.isValidObjectId(messageId)) {
        throw new Error('Invalid message ID');
    }

    const extractFn = deps.extractEmergencyInfo || extractEmergencyInfo;
    const resolveLocationFn =
        deps.resolveIncidentLocation || resolveIncidentLocation;
    const triageFn = deps.triageEmergencyMessage || triageEmergencyMessage;
    const requestContext = deps.requestContext || {
        source: 'worker',
        requestId: `msg-${messageId}`,
    };

    let claimedMessage = null;

    try {
        claimedMessage = await MessageModel.findOneAndUpdate(
            {
                _id: messageId,
                status: { $in: ['pending', 'failed'] },
            },
            { $set: { status: 'processing' } },
            { returnDocument: 'after' }
        );

        if (!claimedMessage) {
            const existingMessage = await MessageModel.findById(messageId);

            if (!existingMessage) {
                throw new Error('Emergency message not found');
            }

            if (existingMessage.status === 'processed') {
                return existingMessage;
            }

            throw new Error('Emergency message is already being processed');
        }

        if (!claimedMessage.rawText || !claimedMessage.rawText.trim()) {
            throw new Error(
                'Message has no text. Audio transcription is not implemented yet.'
            );
        }

        const organization = await OrganizationModel.findById(
            claimedMessage.orgId
        )
            .select('_id name slug region mapCenter isDemo')
            .lean();

        if (!organization) {
            throw new Error('Organization not found for message');
        }

        if (!organization.isDemo || isDemoSimulationRunningForOrg(organization._id)) {
            emitVictimStage({
                sessionId: claimedMessage.sessionId,
                type: 'processing',
                stage: 'ai_processing',
                text: 'AI processing.',
            });
        }

        let extractedData;
        try {
            extractedData = await extractFn(claimedMessage.rawText);
        } catch (error) {
            if (!organization.isDemo || !isDemoSimulationRunningForOrg(organization._id)) {
                throw error;
            }
            console.warn(
                '[Demo Simulation] AI extraction failed; using conservative local extraction:',
                error?.message || 'Unknown AI extraction error'
            );
            extractedData = buildDemoFallbackExtraction(
                claimedMessage.rawText,
                claimedMessage.locationText
            );
        }

        const explicitCoords = claimedMessage.victimLocation?.coordinates;
        const hasExplicitVictimCoords =
            Array.isArray(explicitCoords) &&
            explicitCoords.length === 2 &&
            typeof explicitCoords[0] === 'number' &&
            typeof explicitCoords[1] === 'number';

        const locationInput = hasExplicitVictimCoords
            ? {
                  ...extractedData.location,
                  mentioned:
                      extractedData.location?.mentioned ||
                      claimedMessage.locationText ||
                      '',
                  longitude: explicitCoords[0],
                  latitude: explicitCoords[1],
              }
            : extractedData.location;

        const locationResult = await resolveLocationFn({
            extractedLocation: locationInput,
            organization,
        });

        const enrichedExtractedData = {
            ...extractedData,
            location: {
                ...extractedData.location,
                latitude: locationResult.latitude ?? null,
                longitude: locationResult.longitude ?? null,
                location_confidence: locationResult.locationConfidence || 'none',
                source: locationResult.locationSource || 'none',
            },
        };

        const triageResult = await triageFn({
            message: claimedMessage,
            extractedData: enrichedExtractedData,
            locationResult,
            requestContext,
            ...(deps.duplicateDetectorFn
                ? { duplicateDetectorFn: deps.duplicateDetectorFn }
                : {}),
        });

        const updatedMessage = await MessageModel.findOneAndUpdate(
            {
                _id: messageId,
                status: 'processing',
            },
            {
                $set: {
                    extractedData: enrichedExtractedData,
                    incidentId: triageResult.incidentId || null,
                    candidateIncidentId:
                        triageResult.candidateIncidentId || null,
                    triageOutcome: triageResult.outcome || null,
                    triageReason: triageResult.reason || null,
                    status: 'processed',
                },
            },
            {
                returnDocument: 'after',
                runValidators: true,
            }
        );

        if (!updatedMessage) {
            throw new Error('Message status changed concurrently during processing');
        }

        console.log(
            `Emergency message processed successfully: ${messageId} (${triageResult.outcome})`
        );

        if (!organization.isDemo && updatedMessage.incidentId && claimedMessage.sessionId) {
            emitVictimStage({
                sessionId: claimedMessage.sessionId,
                type: 'processing',
                stage: 'incident_created',
                text: 'Incident created and routed to Coordinator.',
                incidentId: updatedMessage.incidentId,
                incidentLocation:
                    locationResult?.hasReliableCoordinates &&
                    typeof locationResult.longitude === 'number' &&
                    typeof locationResult.latitude === 'number'
                        ? {
                              longitude: locationResult.longitude,
                              latitude: locationResult.latitude,
                          }
                        : null,
            });
        }

        handleDemoMessageProcessed({
            message: updatedMessage,
            organization,
            triageResult,
        });

        await createAuditLog(
            {
                orgId: claimedMessage.orgId,
                actorId: null,
                actorRole: 'system',
                actorType: 'system',
                action: AUDIT_ACTIONS.EMERGENCY_MESSAGE_PROCESSED,
                entityType: 'message',
                entityId: updatedMessage._id,
                description: `Emergency message processed with outcome '${triageResult.outcome}'`,
                requestContext,
                source: requestContext.source || 'worker',
                metadata: {
                    triageOutcome: updatedMessage.triageOutcome,
                    incidentId: updatedMessage.incidentId?.toString() || null,
                    candidateIncidentId:
                        updatedMessage.candidateIncidentId?.toString() || null,
                },
            },
            { critical: false }
        );

        return updatedMessage;
    } catch (error) {
        console.error(
            `Emergency processing failed for ${messageId}:`,
            error.message
        );

        if (claimedMessage) {
            try {
                await MessageModel.updateOne(
                    {
                        _id: messageId,
                        status: 'processing',
                    },
                    { $set: { status: 'failed' } }
                );
            } catch (dbError) {
                console.error(
                    'Failed to update message status:',
                    dbError.message
                );
            }

            if (claimedMessage.orgId) {
                await notifyProcessingFailure({
                    orgId: claimedMessage.orgId,
                    messageId: claimedMessage._id,
                    reason: error?.message || 'Emergency processing error',
                });

                await createAuditLog(
                    {
                        orgId: claimedMessage.orgId,
                        actorId: null,
                        actorRole: 'system',
                        actorType: 'system',
                        action: AUDIT_ACTIONS.EMERGENCY_MESSAGE_FAILED,
                        entityType: 'message',
                        entityId: claimedMessage._id,
                        description: 'Emergency message processing failed',
                        requestContext,
                        source: requestContext.source || 'worker',
                        metadata: {
                            errorMessage: sanitizeAuditText(
                                error?.message || 'Processing failure',
                                300
                            ),
                        },
                    },
                    { critical: false }
                );
            }
        }

        throw error;
    }
};
