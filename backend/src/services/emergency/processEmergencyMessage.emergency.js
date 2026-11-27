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
            .select('_id name slug region mapCenter')
            .lean();

        if (!organization) {
            throw new Error('Organization not found for message');
        }

        const extractedData = await extractFn(claimedMessage.rawText);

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
