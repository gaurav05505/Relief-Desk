import crypto from 'crypto';
import mongoose from 'mongoose';
import Organization from '../models/Organization.model.js';
import Incident from '../models/Incident.model.js';
import Message from '../models/Message.model.js';
import emergencyQueue from '../queues/emergency.queue.js';
import { AUDIT_ACTIONS } from '../models/AuditLog.model.js';
import { createAuditLog } from '../services/audit/auditLog.service.js';
import Assignment from '../models/Assignment.model.js';
import ResourceFulfillment from '../models/ResourceFulfillment.model.js';
import {
    DEMO_ORG_SLUG,
    ensureDemoOrganization,
    isDemoEnvironmentEnabled,
} from '../services/demo/demoSeed.service.js';
import {
    emitVictimStage,
    getSimulationStatus,
    isDemoSimulationRunningForOrg,
} from '../services/demo/simulation.service.js';
import { generateVictimChatReply } from '../services/ai/victimChat.ai.js';

export const getPublicOrgContext = async (req, res) => {
    try {
        const rawSlug = typeof req.query?.orgSlug === 'string'
            ? req.query.orgSlug.trim().toLowerCase()
            : '';
        const rawOrgId = typeof req.query?.orgId === 'string'
            ? req.query.orgId.trim()
            : '';

        if (
            (rawSlug === DEMO_ORG_SLUG || req.query?.demo === 'true') &&
            isDemoEnvironmentEnabled()
        ) {
            const { organization } = await ensureDemoOrganization();
            return res.status(200).json({
                success: true,
                data: {
                    name: organization.name,
                    slug: organization.slug,
                    region: organization.region || null,
                    mapCenter: organization.mapCenter || null,
                    isDemo: true,
                },
            });
        }

        let org = null;
        if (rawSlug) {
            org = await Organization.findOne({ slug: rawSlug })
                .select('name slug region mapCenter isDemo')
                .lean();
        } else if (rawOrgId && mongoose.isValidObjectId(rawOrgId)) {
            org = await Organization.findById(rawOrgId)
                .select('name slug region mapCenter isDemo')
                .lean();
        }

        if (!org && !rawSlug) {
            org = await Organization.findOne({ isDemo: { $ne: true } })
                .sort({ createdAt: -1 })
                .select('name slug region mapCenter isDemo')
                .lean();
            if (!org) {
                org = await Organization.findOne({})
                    .sort({ createdAt: -1 })
                    .select('name slug region mapCenter isDemo')
                    .lean();
            }
        }

        if (!org) {
            return res.status(404).json({
                success: false,
                message: 'Organization not found.',
            });
        }

        return res.status(200).json({
            success: true,
            data: {
                name: org.name,
                slug: org.slug,
                region: org.region || null,
                mapCenter: org.mapCenter || null,
                isDemo: Boolean(org.isDemo),
            },
        });
    } catch (error) {
        console.error('Public org context error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load organization context.',
        });
    }
};

export const listPublicOrganizations = async (req, res) => {
    try {
        const filter = isDemoEnvironmentEnabled() ? {} : { isDemo: { $ne: true } };
        const orgs = await Organization.find(filter)
            .sort({ isDemo: 1, createdAt: -1 })
            .limit(30)
            .select('name slug region isDemo')
            .lean();

        return res.status(200).json({
            success: true,
            data: orgs.map((org) => ({
                name: org.name,
                slug: org.slug,
                region: org.region || null,
                isDemo: Boolean(org.isDemo),
            })),
        });
    } catch (error) {
        console.error('List public organizations error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to load organizations.',
        });
    }
};

export const submitMessage = async (req, res) => {
    try {
        const {
            orgSlug,
            incidentId,
            rawText,
            audioUrl,
            language = 'en',
            location = null,
            locationText = null,
        } = req.body || {};

        if (!orgSlug || typeof orgSlug !== 'string' || !orgSlug.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Organization identifier is required.',
            });
        }

        const text = typeof rawText === 'string' ? rawText.trim() : '';

        if (text.length > 5000) {
            return res.status(400).json({
                success: false,
                message: 'Message cannot exceed 5000 characters.',
            });
        }

        if (audioUrl !== undefined && audioUrl !== null && typeof audioUrl !== 'string') {
            return res.status(400).json({
                success: false,
                message: 'Invalid audio URL.',
            });
        }

        const cleanAudioUrl = typeof audioUrl === 'string' ? audioUrl.trim() : '';

        if (!text && !cleanAudioUrl) {
            return res.status(400).json({
                success: false,
                message: 'Please provide text or audio.',
            });
        }

        const organization = await Organization.findOne({
            slug: orgSlug.trim().toLowerCase(),
        }).select('_id isDemo');

        if (!organization) {
            return res.status(404).json({
                success: false,
                message: 'Organization not found.',
            });
        }

        if (organization.isDemo && !isDemoEnvironmentEnabled()) {
            return res.status(403).json({
                success: false,
                message: 'Demo organization is disabled in production.',
            });
        }

        if (incidentId) {
            if (typeof incidentId !== 'string' || !/^[0-9a-fA-F]{24}$/.test(incidentId)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid incident ID.',
                });
            }

            const incident = await Incident.findOne({
                _id: incidentId,
                orgId: organization._id,
            }).select('_id');

            if (!incident) {
                return res.status(404).json({
                    success: false,
                    message: 'Incident not found.',
                });
            }
        }

        if (typeof language !== 'string' || !/^[a-z]{2,3}(-[A-Z]{2})?$/.test(language)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid language code.',
            });
        }

        let parsedVictimLocation = undefined;
        if (location !== undefined && location !== null) {
            let lon;
            let lat;
            if (Array.isArray(location.coordinates) && location.coordinates.length === 2) {
                [lon, lat] = location.coordinates;
            } else {
                lon = location.longitude;
                lat = location.latitude;
            }
            if (
                typeof lon !== 'number' ||
                typeof lat !== 'number' ||
                !Number.isFinite(lon) ||
                !Number.isFinite(lat) ||
                lon < -180 ||
                lon > 180 ||
                lat < -90 ||
                lat > 90
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid location coordinates.',
                });
            }
            parsedVictimLocation = {
                type: 'Point',
                coordinates: [lon, lat],
            };
        }

        let cleanLocationText = null;
        if (locationText !== undefined && locationText !== null) {
            if (typeof locationText !== 'string' || locationText.trim().length > 300) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid location text.',
                });
            }
            cleanLocationText = locationText.trim() || null;
        }

        const sessionId = crypto.randomBytes(32).toString('hex');

        const message = await Message.create({
            orgId: organization._id,
            incidentId: incidentId || null,
            sessionId,
            rawText: text,
            audioUrl: cleanAudioUrl || null,
            language,
            ...(parsedVictimLocation ? { victimLocation: parsedVictimLocation } : {}),
            ...(cleanLocationText ? { locationText: cleanLocationText } : {}),
            status: 'pending',
        });

        await createAuditLog(
            {
                orgId: organization._id,
                actorId: null,
                actorRole: 'system',
                actorType: 'system',
                action: AUDIT_ACTIONS.EMERGENCY_MESSAGE_RECEIVED,
                entityType: 'message',
                entityId: message._id,
                description: 'Emergency report received for processing',
                requestContext: req.requestContext,
                source: 'api',
                metadata: {
                    language,
                    hasAudio: Boolean(cleanAudioUrl),
                },
            },
            { critical: false }
        );

        try {
            await emergencyQueue.add(
                'process-emergency',
                {
                    messageId: message._id.toString(),
                },
                {
                    jobId: `emergency-${message._id}`,
                }
            );
        } catch (queueError) {
            console.error(
                `Failed to enqueue emergency message ${message._id}:`,
                queueError.message
            );

            try {
                message.status = 'failed';
                await message.save();
            } catch (dbError) {
                console.error(
                    `Failed to mark unqueued message ${message._id} as failed:`,
                    dbError.message
                );
            }

            return res.status(503).json({
                success: false,
                message: 'Message saved, but failed to schedule background processing.',
                data: {
                    messageId: message._id,
                    sessionId: message.sessionId,
                    status: message.status,
                },
            });
        }

        if (!organization.isDemo || isDemoSimulationRunningForOrg(organization._id)) {
            emitVictimStage({
                sessionId: message.sessionId,
                type: 'received',
                stage: 'request_received',
                text: 'Request received.',
            });
        }

        return res.status(201).json({
            success: true,
            message: 'Message received successfully.',
            data: {
                messageId: message._id,
                sessionId: message.sessionId,
                status: message.status,
            },
        });
    } catch (error) {
        console.error('Message submission error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to submit message.',
        });
    }
};

export const getMessage = async (req, res) => {
    try {
        const rawSessionId = req.headers['x-session-id'];
        const sessionId = typeof rawSessionId === 'string' ? rawSessionId.trim().toLowerCase() : '';

        if (!sessionId || !/^[a-f0-9]{64}$/.test(sessionId)) {
            return res.status(400).json({
                success: false,
                message: 'Valid session ID is required.',
            });
        }

        const messages = await Message.find({
            sessionId,
        })
            .select('rawText audioUrl language status incidentId createdAt')
            .sort({ createdAt: 1 })
            .limit(100)
            .lean();

        return res.status(200).json({
            success: true,
            count: messages.length,
            data: {
                messages,
            },
        });
    } catch (error) {
        console.error('Message retrieval error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve messages.',
        });
    }
};

export const getSessionStatus = async (req, res) => {
    try {
        const raw = req.params?.sessionId;
        const sessionId = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
        if (!sessionId || !/^[a-f0-9]{64}$/.test(sessionId)) {
            return res.status(400).json({
                success: false,
                message: 'Valid session ID is required.',
            });
        }

        const msg = await Message.findOne({ sessionId })
            .select('status triageOutcome incidentId orgId createdAt')
            .lean();

        if (!msg) {
            return res.status(404).json({
                success: false,
                message: 'Session not found.',
            });
        }

        let incident = null;
        let assignment = null;
        let fulfillment = null;

        if (msg.incidentId) {
            incident = await Incident.findById(msg.incidentId)
                .select('status reviewStatus urgency summary locationText location assignedVolunteerId')
                .lean();

            assignment = await Assignment.findOne({
                incidentId: msg.incidentId,
                status: { $in: ['pending', 'accepted', 'in_progress', 'completed'] },
            })
                .sort({ assignedAt: -1 })
                .populate('volunteerId', 'name location availability isSimulated')
                .lean();

            fulfillment = await ResourceFulfillment.findOne({
                incidentId: msg.incidentId,
            })
                .sort({ createdAt: -1 })
                .select('resourceType quantity unit status verifiedAt')
                .lean();
        }

        const volCoords = assignment?.volunteerId?.location?.coordinates;
        return res.status(200).json({
            success: true,
            data: {
                sessionId,
                messageStatus: msg.status,
                triageOutcome: msg.triageOutcome,
                incident: incident
                    ? {
                          id: incident._id,
                          status: incident.status,
                          reviewStatus: incident.reviewStatus,
                          summary: incident.summary,
                          incidentLocation:
                              incident.location?.coordinates?.length === 2
                                  ? {
                                        longitude: incident.location.coordinates[0],
                                        latitude: incident.location.coordinates[1],
                                    }
                                  : null,
                      }
                    : null,
                assignment: assignment
                    ? {
                          id: assignment._id,
                          status: assignment.status,
                          volunteerName: assignment.volunteerId?.name || null,
                          isSimulated: Boolean(assignment.volunteerId?.isSimulated),
                          responderLocation:
                              Array.isArray(volCoords) && volCoords.length === 2
                                  ? { longitude: volCoords[0], latitude: volCoords[1] }
                                  : null,
                      }
                    : null,
                fulfillment: fulfillment || null,
            },
        });
    } catch (error) {
        console.error('Session status error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve session status.',
        });
    }
};

export const chatWithSessionAssistant = async (req, res) => {
    try {
        const raw = req.params?.sessionId;
        const sessionId = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
        if (!sessionId || !/^[a-f0-9]{64}$/.test(sessionId)) {
            return res.status(400).json({
                success: false,
                message: 'Valid session ID is required.',
            });
        }

        const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
        if (!rawMessage) {
            return res.status(400).json({
                success: false,
                message: 'Message text is required.',
            });
        }
        if (rawMessage.length > 1500) {
            return res.status(400).json({
                success: false,
                message: 'Message cannot exceed 1500 characters.',
            });
        }

        const msg = await Message.findOne({ sessionId })
            .select('orgId incidentId rawText status')
            .lean();

        if (!msg) {
            return res.status(404).json({
                success: false,
                message: 'Session not found.',
            });
        }

        const [organization, incident] = await Promise.all([
            Organization.findById(msg.orgId).select('name slug isDemo').lean(),
            msg.incidentId
                ? Incident.findById(msg.incidentId)
                      .select('category urgency status reviewStatus summary locationText location')
                      .lean()
                : null,
        ]);

        let assignment = null;
        if (msg.incidentId) {
            assignment = await Assignment.findOne({
                incidentId: msg.incidentId,
                status: { $in: ['pending', 'accepted', 'in_progress', 'completed'] },
            })
                .sort({ assignedAt: -1 })
                .populate('volunteerId', 'name location availability isSimulated')
                .lean();
        }

        const result = await generateVictimChatReply({
            organization,
            incident,
            assignment,
            volunteer: assignment?.volunteerId || null,
            messageText: rawMessage,
            history: req.body?.history,
        });

        return res.status(200).json({
            success: true,
            data: result,
        });
    } catch (error) {
        console.error('Victim AI chat error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to generate assistant reply right now.',
        });
    }
};