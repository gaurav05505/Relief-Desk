import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import Assignment, {
    ACTIVE_ASSIGNMENT_STATUSES,
} from '../models/Assignment.model.js';
import Incident from '../models/Incident.model.js';
import User from '../models/User.model.js';
import Volunteer from '../models/Volunteer.model.js';
import Organization from '../models/Organization.model.js';
import VolunteerInvite from '../models/VolunteerInvite.model.js';
import genToken from '../utils/generateToken.util.js';
import {
    createVolunteerInviteSchema,
    listOrgVolunteersQuerySchema,
    updateVolunteerAvailabilitySchema,
    updateVolunteerProfileSchema,
    verifyVolunteerCapacitySchema,
    volunteerRegisterSchema,
    volunteerLoginSchema,
} from '../validators/volunteer.validator.js';
import { AUDIT_ACTIONS } from '../models/AuditLog.model.js';
import { emitVictimIncidentUpdate } from '../realtime/victimUpdates.js';
import {
    createAuditLog,
    createAuditLogs,
} from '../services/audit/auditLog.service.js';
import { notifyVolunteerAvailabilityChanged } from '../services/notification/notificationDispatch.service.js';
import {
    deriveIncidentRequirements,
    normalizeResourceName,
} from '../services/incident/resourceGap.service.js';
import { emitToOrgRoom } from '../realtime/socket.js';

const hashInviteToken = (token) =>
    crypto.createHash('sha256').update(token).digest('hex');

const isTransactionUnsupportedError = (error) =>
    error?.code === 20 ||
    /Transaction numbers are only allowed|does not support retryable writes/i.test(
        error?.message || ''
    );

const serializeCapacityMap = (rawCapacity) => {
    if (!rawCapacity) return null;
    const entries =
        rawCapacity instanceof Map
            ? Array.from(rawCapacity.entries())
            : typeof rawCapacity === 'object' && !Array.isArray(rawCapacity)
              ? Object.entries(rawCapacity)
              : [];

    if (entries.length === 0) return null;
    const out = {};
    for (const [k, v] of entries) {
        if (typeof v === 'number' && Number.isFinite(v)) {
            out[k] = v;
        }
    }
    return Object.keys(out).length > 0 ? out : null;
};

const normalizeStringArray = (items = []) => {
    const seen = new Set();
    const out = [];
    for (const item of items) {
        const cleaned = String(item || '').trim().toLowerCase();
        if (cleaned && !seen.has(cleaned)) {
            seen.add(cleaned);
            out.push(cleaned);
        }
    }
    return out;
};

const normalizeCapacityInput = (rawObj) => {
    if (!rawObj || typeof rawObj !== 'object') return null;
    const out = {};
    for (const [key, val] of Object.entries(rawObj)) {
        const normalizedKey =
            normalizeResourceName(key) ||
            key.trim().toLowerCase().replace(/\s+/g, '_');
        if (normalizedKey && typeof val === 'number' && Number.isFinite(val)) {
            out[normalizedKey] = val;
        }
    }
    return Object.keys(out).length > 0 ? out : null;
};

const computeHaversineMeters = (coordsA, coordsB) => {
    if (
        !Array.isArray(coordsA) ||
        coordsA.length !== 2 ||
        !Array.isArray(coordsB) ||
        coordsB.length !== 2
    ) {
        return null;
    }
    const [lon1, lat1] = coordsA;
    const [lon2, lat2] = coordsB;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371000;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
};

const resolveAuthorizedOrgIds = (req) => {
    const userOrgIds = (req.user?.orgIds || []).map((id) => id.toString());
    if (userOrgIds.length === 0) {
        const err = new Error('Forbidden: user is not associated with any organization');
        err.statusCode = 403;
        throw err;
    }

    const requestedOrgId =
        req.query?.orgId || req.headers['x-org-id'] || null;

    if (requestedOrgId) {
        const requestedStr = requestedOrgId.toString();
        if (!userOrgIds.includes(requestedStr)) {
            const err = new Error('Forbidden: no access to this organization');
            err.statusCode = 403;
            throw err;
        }
        return [new mongoose.Types.ObjectId(requestedStr)];
    }

    return userOrgIds
        .filter((id) => mongoose.isValidObjectId(id))
        .map((id) => new mongoose.Types.ObjectId(id));
};

const formatVolunteer = (volunteer) => {
    const orgPopulated =
        volunteer.orgId && typeof volunteer.orgId === 'object' && volunteer.orgId.name;

    return {
        id: volunteer._id,
        userId: volunteer.userId,
        name: volunteer.name,
        phone: volunteer.phone,
        skills: Array.isArray(volunteer.skills) ? volunteer.skills : [],
        equipment: Array.isArray(volunteer.equipment) ? volunteer.equipment : [],
        declaredCapacity: serializeCapacityMap(volunteer.declaredCapacity),
        verifiedCapacity: serializeCapacityMap(volunteer.verifiedCapacity),
        capacityVerifiedAt: volunteer.capacityVerifiedAt || null,
        location: volunteer.location,
        locationText: volunteer.locationText || '',
        availability: volunteer.availability,
        isSimulated: Boolean(volunteer.isSimulated),
        activeAssignmentId: volunteer.activeAssignmentId || null,
        needsAssistance: Boolean(volunteer.needsAssistance),
        locationUpdatedAt: volunteer.locationUpdatedAt || null,
        lastStatusUpdatedAt: volunteer.lastStatusUpdatedAt || null,
        orgId: orgPopulated ? volunteer.orgId._id : volunteer.orgId,
        ...(orgPopulated
            ? {
                  organization: {
                      id: volunteer.orgId._id,
                      name: volunteer.orgId.name,
                      slug: volunteer.orgId.slug,
                      type: volunteer.orgId.type,
                      region: volunteer.orgId.region,
                  },
              }
            : {}),
    };
};

const runVolunteerRegistrationWrite = async ({
    inviteId,
    name,
    email,
    passwordHash,
    phone,
    skills,
    equipment,
    declaredCapacity,
    location,
    locationText,
    orgId,
}) => {
    const executeSteps = async (session = null) => {
        const sessionOpts = session ? { session } : {};
        const now = new Date();

        const consumedInvite = await VolunteerInvite.findOneAndUpdate(
            {
                _id: inviteId,
                revokedAt: null,
                expiresAt: { $gt: now },
                $expr: { $lt: ['$usedCount', '$maxUses'] },
            },
            { $inc: { usedCount: 1 } },
            { returnDocument: 'after', ...sessionOpts }
        );

        if (!consumedInvite) {
            const err = new Error('Invalid or expired invitation token');
            err.statusCode = 400;
            throw err;
        }

        const [user] = await User.create(
            [
                {
                    name,
                    email,
                    passwordHash,
                    role: 'volunteer',
                    orgIds: [orgId],
                },
            ],
            sessionOpts
        );

        const [volunteer] = await Volunteer.create(
            [
                {
                    userId: user._id,
                    name,
                    phone,
                    skills,
                    equipment,
                    declaredCapacity,
                    location: {
                        type: 'Point',
                        coordinates: [location.longitude, location.latitude],
                    },
                    locationText,
                    availability: 'offline',
                    orgId,
                },
            ],
            sessionOpts
        );

        return { user, volunteer };
    };

    const session = await mongoose.startSession();
    try {
        session.startTransaction();
        const result = await executeSteps(session);
        await session.commitTransaction();
        return result;
    } catch (error) {
        if (session.inTransaction()) {
            await session.abortTransaction();
        }

        // Local standalone mongod does not support replica-set transactions;
        // fall back to sequential execution with explicit compensating rollback.
        if (!isTransactionUnsupportedError(error)) {
            throw error;
        }
    } finally {
        await session.endSession();
    }

    let inviteClaimed = false;
    let createdUserId = null;
    let createdVolunteerId = null;

    try {
        const now = new Date();
        const consumedInvite = await VolunteerInvite.findOneAndUpdate(
            {
                _id: inviteId,
                revokedAt: null,
                expiresAt: { $gt: now },
                $expr: { $lt: ['$usedCount', '$maxUses'] },
            },
            { $inc: { usedCount: 1 } },
            { returnDocument: 'after' }
        );

        if (!consumedInvite) {
            const err = new Error('Invalid or expired invitation token');
            err.statusCode = 400;
            throw err;
        }
        inviteClaimed = true;

        const user = await User.create({
            name,
            email,
            passwordHash,
            role: 'volunteer',
            orgIds: [orgId],
        });
        createdUserId = user._id;

        const volunteer = await Volunteer.create({
            userId: user._id,
            name,
            phone,
            skills,
            equipment,
            declaredCapacity,
            location: {
                type: 'Point',
                coordinates: [location.longitude, location.latitude],
            },
            locationText,
            availability: 'offline',
            orgId,
        });
        createdVolunteerId = volunteer._id;

        return { user, volunteer };
    } catch (fallbackError) {
        if (createdVolunteerId) {
            await Volunteer.deleteOne({ _id: createdVolunteerId }).catch(() => {});
        }
        if (createdUserId) {
            await User.deleteOne({ _id: createdUserId }).catch(() => {});
        }
        if (inviteClaimed) {
            await VolunteerInvite.updateOne(
                { _id: inviteId, usedCount: { $gt: 0 } },
                { $inc: { usedCount: -1 } }
            ).catch(() => {});
        }
        throw fallbackError;
    }
};

export const createVolunteerInvitation = async (req, res) => {
    try {
        const result = createVolunteerInviteSchema.safeParse(req.body);
        if (!result.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid invitation data',
                errors: result.error.flatten(),
            });
        }

        const { email, maxUses, expiresInHours } = result.data;
        const organization = await Organization.findById(req.orgId).select(
            '_id name slug'
        );

        if (!organization) {
            return res.status(404).json({
                success: false,
                message: 'Organization not found',
            });
        }

        const rawToken = crypto.randomBytes(24).toString('hex');
        const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);

        const invite = await VolunteerInvite.create({
            orgId: organization._id,
            createdBy: req.user._id,
            tokenHash: hashInviteToken(rawToken),
            email: email || null,
            maxUses,
            expiresAt,
        });

        await createAuditLog(
            {
                orgId: organization._id,
                actorId: req.user._id,
                actorRole: req.user.role,
                actorType: 'user',
                action: AUDIT_ACTIONS.VOLUNTEER_INVITE_CREATED,
                entityType: 'volunteer_invite',
                entityId: invite._id,
                description: 'Coordinator created volunteer invitation',
                changes: {
                    before: null,
                    after: {
                        maxUses: invite.maxUses,
                        expiresAt: invite.expiresAt,
                        restrictedEmail: Boolean(invite.email),
                    },
                },
                requestContext: req.requestContext,
            },
            { critical: true }
        );

        return res.status(201).json({
            success: true,
            message: 'Volunteer invitation created',
            data: {
                invitationId: invite._id,
                orgId: organization._id,
                inviteToken: rawToken,
                email: invite.email,
                maxUses: invite.maxUses,
                expiresAt: invite.expiresAt,
            },
        });
    } catch (error) {
        console.error('Create volunteer invitation error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Failed to create volunteer invitation',
        });
    }
};

export const listVolunteerInvitations = async (req, res) => {
    try {
        const orgIds = resolveAuthorizedOrgIds(req);
        const now = new Date();
        const invites = await VolunteerInvite.find({ orgId: { $in: orgIds } })
            .select('_id orgId email maxUses usedCount expiresAt revokedAt createdAt')
            .sort({ createdAt: -1 })
            .limit(50)
            .lean();

        const data = invites.map((inv) => {
            const status = inv.revokedAt
                ? 'revoked'
                : inv.expiresAt <= now
                  ? 'expired'
                  : inv.usedCount >= inv.maxUses
                    ? 'exhausted'
                    : 'active';
            return {
                id: inv._id,
                orgId: inv.orgId,
                email: inv.email || null,
                maxUses: inv.maxUses,
                usedCount: inv.usedCount,
                expiresAt: inv.expiresAt,
                revokedAt: inv.revokedAt || null,
                status,
                createdAt: inv.createdAt,
            };
        });

        return res.status(200).json({
            success: true,
            count: data.length,
            data,
        });
    } catch (error) {
        return res.status(error?.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to list volunteer invitations',
        });
    }
};

export const revokeVolunteerInvitation = async (req, res) => {
    try {
        const { invitationId } = req.params;
        if (!mongoose.isValidObjectId(invitationId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid invitation ID',
            });
        }

        const orgIds = resolveAuthorizedOrgIds(req);
        const invite = await VolunteerInvite.findById(invitationId);
        if (!invite) {
            return res.status(404).json({
                success: false,
                message: 'Invitation not found',
            });
        }

        const hasAccess = orgIds.some(
            (id) => id.toString() === invite.orgId.toString()
        );
        if (!hasAccess) {
            return res.status(403).json({
                success: false,
                message: 'Forbidden: invitation does not belong to your organization',
            });
        }

        if (!invite.revokedAt) {
            invite.revokedAt = new Date();
            await invite.save();

            await createAuditLog(
                {
                    orgId: invite.orgId,
                    actorId: req.user._id,
                    actorRole: req.user.role,
                    actorType: 'user',
                    action: AUDIT_ACTIONS.VOLUNTEER_INVITE_REVOKED,
                    entityType: 'volunteer_invite',
                    entityId: invite._id,
                    description: 'Coordinator revoked volunteer invitation',
                    requestContext: req.requestContext,
                },
                { critical: true }
            );
        }

        return res.status(200).json({
            success: true,
            message: 'Invitation revoked',
            data: {
                id: invite._id,
                revokedAt: invite.revokedAt,
            },
        });
    } catch (error) {
        return res.status(error?.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to revoke invitation',
        });
    }
};

export const registerVolunteer = async (req, res) => {
    try {
        const result = volunteerRegisterSchema.safeParse(req.body);
        if (!result.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid volunteer registration data',
                errors: result.error.flatten(),
            });
        }

        const {
            name,
            email,
            password,
            phone,
            inviteToken,
            skills,
            equipment,
            declaredCapacity,
            location,
            locationText,
        } = result.data;

        const invite = await VolunteerInvite.findOne({
            tokenHash: hashInviteToken(inviteToken),
            revokedAt: null,
            expiresAt: { $gt: new Date() },
        });

        if (!invite || invite.usedCount >= invite.maxUses) {
            return res.status(400).json({
                success: false,
                message: 'Invalid or expired invitation token',
            });
        }

        if (invite.email && invite.email !== email) {
            return res.status(403).json({
                success: false,
                message: 'Invitation token is not valid for this email',
            });
        }

        const organization = await Organization.findById(invite.orgId).select(
            '_id name slug type region'
        );

        if (!organization) {
            return res.status(404).json({
                success: false,
                message: 'Organization not found',
            });
        }

        const [existingUser, existingVolunteer] = await Promise.all([
            User.findOne({ email }).select('_id').lean(),
            Volunteer.findOne({ phone }).select('_id').lean(),
        ]);

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: 'Email already registered',
            });
        }

        if (existingVolunteer) {
            return res.status(409).json({
                success: false,
                message: 'Phone number already registered',
            });
        }

        const passwordHash = await bcrypt.hash(password, 12);

        const { user, volunteer } = await runVolunteerRegistrationWrite({
            inviteId: invite._id,
            name,
            email,
            passwordHash,
            phone,
            skills: normalizeStringArray(skills),
            equipment: normalizeStringArray(equipment),
            declaredCapacity: normalizeCapacityInput(declaredCapacity),
            location,
            locationText: locationText || '',
            orgId: organization._id,
        });

        await createAuditLogs(
            [
                {
                    orgId: organization._id,
                    actorId: user._id,
                    actorRole: user.role,
                    actorType: 'user',
                    action: AUDIT_ACTIONS.VOLUNTEER_INVITE_USED,
                    entityType: 'volunteer_invite',
                    entityId: invite._id,
                    description: 'Volunteer invitation redeemed during registration',
                    requestContext: req.requestContext,
                    metadata: {
                        volunteerId: volunteer._id.toString(),
                    },
                },
                {
                    orgId: organization._id,
                    actorId: user._id,
                    actorRole: user.role,
                    actorType: 'user',
                    action: AUDIT_ACTIONS.VOLUNTEER_REGISTERED,
                    entityType: 'volunteer',
                    entityId: volunteer._id,
                    description: `Volunteer ${volunteer.name} registered for organization`,
                    changes: {
                        before: null,
                        after: {
                            name: volunteer.name,
                            skills: volunteer.skills,
                            equipment: volunteer.equipment,
                            availability: volunteer.availability,
                        },
                    },
                    requestContext: req.requestContext,
                },
            ],
            { critical: true }
        );

        const token = genToken(user);

        const formatted = formatVolunteer(volunteer);
        formatted.organization = {
            id: organization._id,
            name: organization.name,
            slug: organization.slug,
            type: organization.type,
            region: organization.region,
        };

        return res.status(201).json({
            success: true,
            message: 'Volunteer registration successful',
            token,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                orgIds: user.orgIds,
            },
            volunteer: formatted,
            organization: formatted.organization,
        });
    } catch (error) {
        if (error?.statusCode === 400) {
            return res.status(400).json({
                success: false,
                message: error.message,
            });
        }

        if (error?.code === 11000) {
            const duplicateField = Object.keys(error.keyPattern || {})[0];
            const message =
                duplicateField === 'phone'
                    ? 'Phone number already registered'
                    : duplicateField === 'email'
                      ? 'Email already registered'
                      : 'Duplicate volunteer account';

            return res.status(409).json({
                success: false,
                message,
            });
        }

        console.error('Volunteer registration error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Volunteer registration failed',
        });
    }
};

export const loginVolunteer = async (req, res) => {
    try {
        const result = volunteerLoginSchema.safeParse(req.body);
        if (!result.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid login data',
                errors: result.error.flatten(),
            });
        }

        const { email, password } = result.data;

        const user = await User.findOne({ email });
        if (!user || user.role !== 'volunteer') {
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password',
            });
        }

        const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
        if (!isPasswordValid) {
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password',
            });
        }

        const volunteer = await Volunteer.findOne({ userId: user._id }).populate(
            'orgId',
            'name slug type region'
        );

        if (!volunteer) {
            return res.status(404).json({
                success: false,
                message: 'Volunteer profile not found',
            });
        }

        const token = genToken(user);

        return res.status(200).json({
            success: true,
            message: 'Volunteer login successful',
            token,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                orgIds: user.orgIds,
            },
            volunteer: formatVolunteer(volunteer),
        });
    } catch (error) {
        console.error('Volunteer login error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Volunteer login failed',
        });
    }
};

export const getVolunteerProfile = async (req, res) => {
    try {
        const volunteer = await Volunteer.findOne({ userId: req.user._id })
            .populate('orgId', 'name slug type region')
            .lean();

        if (!volunteer) {
            return res.status(404).json({
                success: false,
                message: 'Volunteer profile not found',
            });
        }

        return res.status(200).json({
            success: true,
            user: {
                id: req.user._id,
                name: req.user.name,
                email: req.user.email,
                role: req.user.role,
            },
            volunteer: formatVolunteer(volunteer),
        });
    } catch (error) {
        console.error('Get volunteer profile error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Failed to retrieve volunteer profile',
        });
    }
};

export const updateVolunteerProfile = async (req, res) => {
    try {
        const parsed = updateVolunteerProfileSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid volunteer profile update payload',
                errors: parsed.error.flatten(),
            });
        }

        const volunteer = await Volunteer.findOne({ userId: req.user._id });
        if (!volunteer) {
            return res.status(404).json({
                success: false,
                message: 'Volunteer profile not found',
            });
        }

        const payload = parsed.data;
        const before = {};
        const after = {};

        if (payload.name !== undefined && payload.name !== volunteer.name) {
            before.name = volunteer.name;
            volunteer.name = payload.name;
            after.name = payload.name;
            await User.updateOne(
                { _id: req.user._id },
                { $set: { name: payload.name } }
            ).catch(() => {});
        }

        if (payload.phone !== undefined && payload.phone !== volunteer.phone) {
            const duplicatePhone = await Volunteer.findOne({
                phone: payload.phone,
                _id: { $ne: volunteer._id },
            })
                .select('_id')
                .lean();
            if (duplicatePhone) {
                return res.status(409).json({
                    success: false,
                    message: 'Phone number already registered',
                });
            }
            before.phone = volunteer.phone;
            volunteer.phone = payload.phone;
            after.phone = payload.phone;
        }

        if (payload.skills !== undefined) {
            before.skills = [...(volunteer.skills || [])];
            volunteer.skills = normalizeStringArray(payload.skills);
            after.skills = [...volunteer.skills];
        }

        if (payload.equipment !== undefined) {
            before.equipment = [...(volunteer.equipment || [])];
            volunteer.equipment = normalizeStringArray(payload.equipment);
            after.equipment = [...volunteer.equipment];
        }

        if (payload.declaredCapacity !== undefined) {
            before.declaredCapacity = serializeCapacityMap(volunteer.declaredCapacity);
            volunteer.declaredCapacity =
                payload.declaredCapacity === null
                    ? null
                    : normalizeCapacityInput(payload.declaredCapacity);
            after.declaredCapacity = serializeCapacityMap(volunteer.declaredCapacity);
        }

        if (payload.location !== undefined) {
            before.location = volunteer.location?.coordinates || null;
            volunteer.location = {
                type: 'Point',
                coordinates: [payload.location.longitude, payload.location.latitude],
            };
            volunteer.locationUpdatedAt = new Date();
            after.location = volunteer.location.coordinates;
        }

        if (payload.locationText !== undefined) {
            before.locationText = volunteer.locationText || '';
            volunteer.locationText = payload.locationText;
            after.locationText = volunteer.locationText;
        }

        await volunteer.save();
        await volunteer.populate('orgId', 'name slug type region');

        const resolvedOrgId = volunteer.orgId?._id || volunteer.orgId;
        if (payload.location !== undefined && resolvedOrgId && volunteer.availability !== 'offline') {
            emitToOrgRoom({
                orgId: resolvedOrgId,
                event: 'volunteer:location:updated',
                payload: {
                    volunteerId: volunteer._id.toString(),
                    name: volunteer.name,
                    availability: volunteer.availability,
                    activeAssignmentId: volunteer.activeAssignmentId?.toString() || null,
                    location: volunteer.location,
                    locationUpdatedAt: volunteer.locationUpdatedAt?.toISOString() || new Date().toISOString(),
                },
            });

            if (volunteer.activeAssignmentId) {
                const activeAsg = await Assignment.findById(volunteer.activeAssignmentId)
                    .select('incidentId status')
                    .lean();
                if (activeAsg && ['accepted', 'in_progress'].includes(activeAsg.status)) {
                    await emitVictimIncidentUpdate({
                        incidentId: activeAsg.incidentId,
                        orgId: resolvedOrgId,
                        type: 'volunteer_location',
                        stage: 'volunteer_en_route',
                        text: `Volunteer location updated: ${volunteer.name}.`,
                        assignmentId: activeAsg._id,
                        volunteerName: volunteer.name,
                        responderLocation: {
                            longitude: payload.location.longitude,
                            latitude: payload.location.latitude,
                        },
                    });
                }
            }
        }

        await createAuditLog(
            {
                orgId: volunteer.orgId?._id || volunteer.orgId,
                actorId: req.user._id,
                actorRole: 'volunteer',
                actorType: 'user',
                action: AUDIT_ACTIONS.VOLUNTEER_PROFILE_UPDATED,
                entityType: 'volunteer',
                entityId: volunteer._id,
                description: `Volunteer ${volunteer.name} updated self-declared capabilities/profile`,
                changes: { before, after },
                requestContext: req.requestContext,
            },
            { critical: false }
        );

        return res.status(200).json({
            success: true,
            message: 'Volunteer profile updated',
            volunteer: formatVolunteer(volunteer),
        });
    } catch (error) {
        console.error('Update volunteer profile error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Failed to update volunteer profile',
        });
    }
};

export const updateVolunteerAvailability = async (req, res) => {
    try {
        const parsed = updateVolunteerAvailabilitySchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid availability payload',
                errors: parsed.error.flatten(),
            });
        }

        const volunteer = await Volunteer.findOne({ userId: req.user._id });
        if (!volunteer) {
            return res.status(404).json({
                success: false,
                message: 'Volunteer profile not found',
            });
        }

        const targetAvailability = parsed.data.availability;
        const previousAvailability = volunteer.availability;

        if (targetAvailability !== 'busy') {
            const activeCount = await Assignment.countDocuments({
                volunteerId: volunteer._id,
                status: { $in: ['accepted', 'in_progress'] },
            });

            if (activeCount > 0) {
                return res.status(409).json({
                    success: false,
                    message: `Cannot switch availability to '${targetAvailability}' while an active rescue assignment is in progress`,
                });
            }
        }

        volunteer.availability = targetAvailability;
        volunteer.lastStatusUpdatedAt = new Date();
        await volunteer.save();
        await volunteer.populate('orgId', 'name slug type region');

        const resolvedAvailOrgId = volunteer.orgId?._id || volunteer.orgId;
        if (resolvedAvailOrgId) {
            emitToOrgRoom({
                orgId: resolvedAvailOrgId,
                event: 'volunteer:availability:updated',
                payload: {
                    volunteerId: volunteer._id.toString(),
                    availability: targetAvailability,
                    lastStatusUpdatedAt: volunteer.lastStatusUpdatedAt?.toISOString() || new Date().toISOString(),
                },
            });
        }

        if (previousAvailability !== targetAvailability) {
            await notifyVolunteerAvailabilityChanged({
                volunteer,
                previousAvailability,
                newAvailability: targetAvailability,
                actorId: req.user._id,
                idempotencyKeyPrefix: `vol:${volunteer._id}:avail:${Date.now()}`,
            });

            await createAuditLog(
                {
                    orgId: volunteer.orgId?._id || volunteer.orgId,
                    actorId: req.user._id,
                    actorRole: 'volunteer',
                    actorType: 'user',
                    action: AUDIT_ACTIONS.VOLUNTEER_AVAILABILITY_UPDATED,
                    entityType: 'volunteer',
                    entityId: volunteer._id,
                    description: `Volunteer ${volunteer.name} changed availability from ${previousAvailability} to ${targetAvailability}`,
                    changes: {
                        before: { availability: previousAvailability },
                        after: { availability: targetAvailability },
                    },
                    requestContext: req.requestContext,
                },
                { critical: false }
            );
        }

        return res.status(200).json({
            success: true,
            message: `Availability updated to '${targetAvailability}'`,
            volunteer: formatVolunteer(volunteer),
        });
    } catch (error) {
        console.error('Update volunteer availability error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Failed to update volunteer availability',
        });
    }
};

export const listOrgVolunteers = async (req, res) => {
    try {
        const parsed = listOrgVolunteersQuerySchema.safeParse(req.query);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid volunteer query parameters',
                errors: parsed.error.flatten(),
            });
        }

        const orgIds = resolveAuthorizedOrgIds(req);
        const { availability, skill, equipment, search, incidentId } = parsed.data;

        const filter = { orgId: { $in: orgIds } };
        if (availability) filter.availability = availability;
        if (skill) filter.skills = skill.toLowerCase();
        if (equipment) filter.equipment = equipment.toLowerCase();
        if (search) {
            const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            filter.$or = [{ name: regex }, { phone: regex }, { locationText: regex }];
        }

        let targetIncident = null;
        if (incidentId) {
            targetIncident = await Incident.findOne({
                _id: incidentId,
                orgId: { $in: orgIds },
            }).lean();
            if (!targetIncident) {
                return res.status(404).json({
                    success: false,
                    message: 'Incident not found for your organization',
                });
            }
        }

        const volunteers = await Volunteer.find(filter)
            .populate('orgId', 'name slug type region')
            .sort({ availability: 1, name: 1 })
            .lean();

        const volunteerIds = volunteers.map((v) => v._id);
        const activeAssignments = await Assignment.find({
            volunteerId: { $in: volunteerIds },
            orgId: { $in: orgIds },
            status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
        })
            .populate('incidentId', 'summary type urgency locationText status')
            .lean();

        const activeMap = new Map();
        for (const asg of activeAssignments) {
            activeMap.set(asg.volunteerId.toString(), asg);
        }

        const incidentDerived = targetIncident
            ? deriveIncidentRequirements({ incident: targetIncident })
            : null;
        const reqSkills = new Set(
            [
                ...(targetIncident?.requiredSkills || []),
                ...(incidentDerived?.requiredSkills || []),
            ].map((s) => s.toLowerCase())
        );
        const reqEquipment = new Set(
            [
                ...(targetIncident?.requiredEquipment || []),
                ...(incidentDerived?.requiredEquipment || []),
            ].map((e) => e.toLowerCase())
        );

        const data = volunteers.map((vol) => {
            const base = formatVolunteer(vol);
            const activeAsg = activeMap.get(vol._id.toString()) || null;
            const distanceMeters = targetIncident?.location?.coordinates
                ? computeHaversineMeters(
                      vol.location?.coordinates,
                      targetIncident.location.coordinates
                  )
                : null;

            const matchedSkills = (vol.skills || []).filter((s) =>
                reqSkills.has(s.toLowerCase())
            );
            const matchedEquipment = (vol.equipment || []).filter((e) =>
                reqEquipment.has(e.toLowerCase())
            );

            return {
                ...base,
                activeAssignment: activeAsg
                    ? {
                          assignmentId: activeAsg._id,
                          status: activeAsg.status,
                          assignedAt: activeAsg.assignedAt,
                          incidentId: activeAsg.incidentId?._id || activeAsg.incidentId,
                          incidentSummary: activeAsg.incidentId?.summary || '',
                          incidentType: activeAsg.incidentId?.type || '',
                          incidentLocationText: activeAsg.incidentId?.locationText || '',
                      }
                    : null,
                ...(targetIncident
                    ? {
                          distanceMeters,
                          matchedSkills,
                          matchedEquipment,
                      }
                    : {}),
            };
        });

        return res.status(200).json({
            success: true,
            count: data.length,
            data,
        });
    } catch (error) {
        return res.status(error?.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to list organization volunteers',
        });
    }
};

export const getOrgVolunteerById = async (req, res) => {
    try {
        const { volunteerId } = req.params;
        if (!mongoose.isValidObjectId(volunteerId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid volunteer ID',
            });
        }

        const orgIds = resolveAuthorizedOrgIds(req);
        const volunteer = await Volunteer.findById(volunteerId)
            .populate('orgId', 'name slug type region')
            .lean();

        if (!volunteer) {
            return res.status(404).json({
                success: false,
                message: 'Volunteer not found',
            });
        }

        const volOrgId = volunteer.orgId?._id || volunteer.orgId;
        const hasAccess = orgIds.some((id) => id.toString() === volOrgId.toString());
        if (!hasAccess) {
            return res.status(403).json({
                success: false,
                message: 'Forbidden: volunteer does not belong to your organization',
            });
        }

        const assignments = await Assignment.find({
            volunteerId: volunteer._id,
            orgId: volOrgId,
        })
            .populate('incidentId', 'summary type urgency locationText status')
            .sort({ assignedAt: -1 })
            .limit(30)
            .lean();

        return res.status(200).json({
            success: true,
            data: {
                volunteer: formatVolunteer(volunteer),
                assignments,
            },
        });
    } catch (error) {
        return res.status(error?.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to retrieve volunteer details',
        });
    }
};

export const verifyVolunteerCapacity = async (req, res) => {
    try {
        const { volunteerId } = req.params;
        if (!mongoose.isValidObjectId(volunteerId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid volunteer ID',
            });
        }

        const parsed = verifyVolunteerCapacitySchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid verified capacity payload',
                errors: parsed.error.flatten(),
            });
        }

        const orgIds = resolveAuthorizedOrgIds(req);
        const volunteer = await Volunteer.findById(volunteerId);
        if (!volunteer) {
            return res.status(404).json({
                success: false,
                message: 'Volunteer not found',
            });
        }

        const hasAccess = orgIds.some(
            (id) => id.toString() === volunteer.orgId.toString()
        );
        if (!hasAccess) {
            return res.status(403).json({
                success: false,
                message: 'Forbidden: volunteer does not belong to your organization',
            });
        }

        const before = serializeCapacityMap(volunteer.verifiedCapacity);
        volunteer.verifiedCapacity =
            parsed.data.verifiedCapacity === null
                ? null
                : normalizeCapacityInput(parsed.data.verifiedCapacity);
        volunteer.capacityVerifiedAt =
            volunteer.verifiedCapacity === null ? null : new Date();

        await volunteer.save();
        await volunteer.populate('orgId', 'name slug type region');

        const after = serializeCapacityMap(volunteer.verifiedCapacity);

        await createAuditLog(
            {
                orgId: volunteer.orgId?._id || volunteer.orgId,
                actorId: req.user._id,
                actorRole: req.user.role,
                actorType: 'user',
                action: AUDIT_ACTIONS.VOLUNTEER_CAPACITY_VERIFIED,
                entityType: 'volunteer',
                entityId: volunteer._id,
                description: `Coordinator updated verified operational capacity for ${volunteer.name}`,
                changes: {
                    before: { verifiedCapacity: before },
                    after: { verifiedCapacity: after },
                },
                requestContext: req.requestContext,
            },
            { critical: true }
        );

        return res.status(200).json({
            success: true,
            message: 'Volunteer verified capacity updated',
            data: formatVolunteer(volunteer),
        });
    } catch (error) {
        return res.status(error?.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to update verified capacity',
        });
    }
};
