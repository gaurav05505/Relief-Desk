import crypto from 'crypto';
import Organization from '../models/Organization.model.js';
import Incident from '../models/Incident.model.js';
import Message from '../models/Message.model.js';
import emergencyQueue from '../queues/emergency.queue.js';
import { AUDIT_ACTIONS } from '../models/AuditLog.model.js';
import { createAuditLog } from '../services/audit/auditLog.service.js';

export const getPublicOrgContext = async (req, res) => {
    try {
        const rawSlug = typeof req.query?.orgSlug === 'string'
            ? req.query.orgSlug.trim().toLowerCase()
            : '';

        const query = rawSlug ? { slug: rawSlug } : {};
        const org = await Organization.findOne(query)
            .sort({ createdAt: 1 })
            .select('name slug region mapCenter')
            .lean();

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
        }).select('_id');

        if (!organization) {
            return res.status(404).json({
                success: false,
                message: 'Organization not found.',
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