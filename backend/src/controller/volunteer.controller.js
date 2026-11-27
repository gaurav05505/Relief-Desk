import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import User from '../models/User.model.js';
import Volunteer from '../models/Volunteer.model.js';
import Organization from '../models/Organization.model.js';
import VolunteerInvite from '../models/VolunteerInvite.model.js';
import genToken from '../utils/generateToken.util.js';
import {
    createVolunteerInviteSchema,
    volunteerRegisterSchema,
    volunteerLoginSchema,
} from '../validators/volunteer.validator.js';
import { AUDIT_ACTIONS } from '../models/AuditLog.model.js';
import {
    createAuditLog,
    createAuditLogs,
} from '../services/audit/auditLog.service.js';

const hashInviteToken = (token) =>
    crypto.createHash('sha256').update(token).digest('hex');

const isTransactionUnsupportedError = (error) =>
    error?.code === 20 ||
    /Transaction numbers are only allowed|does not support retryable writes/i.test(
        error?.message || ''
    );

const formatVolunteer = (volunteer) => {
    const orgPopulated =
        volunteer.orgId && typeof volunteer.orgId === 'object' && volunteer.orgId.name;

    return {
        id: volunteer._id,
        userId: volunteer.userId,
        name: volunteer.name,
        phone: volunteer.phone,
        equipment: volunteer.equipment,
        location: volunteer.location,
        availability: volunteer.availability,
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
    equipment,
    location,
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
                    equipment,
                    location: {
                        type: 'Point',
                        coordinates: [location.longitude, location.latitude],
                    },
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
            equipment,
            location: {
                type: 'Point',
                coordinates: [location.longitude, location.latitude],
            },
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
            equipment,
            location,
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
            equipment,
            location,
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
            volunteer: formatVolunteer(volunteer),
            organization: {
                id: organization._id,
                name: organization.name,
                slug: organization.slug,
                type: organization.type,
                region: organization.region,
            },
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
