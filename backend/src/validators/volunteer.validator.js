import { z } from 'zod';

const objectIdSchema = z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid MongoDB ObjectId');

const capacityRecordSchema = z
    .record(
        z.string().trim().min(1).max(60),
        z.number().finite().min(0).max(100000)
    )
    .refine((obj) => Object.keys(obj).length <= 20, {
        message: 'Maximum 20 capacity entries allowed',
    });

const locationInputSchema = z
    .object({
        longitude: z.number().finite().min(-180).max(180),
        latitude: z.number().finite().min(-90).max(90),
    })
    .strict();

export const createVolunteerInviteSchema = z
    .object({
        orgId: objectIdSchema,
        email: z.string().trim().email().toLowerCase().optional(),
        maxUses: z.number().int().min(1).max(100).optional().default(1),
        expiresInHours: z.number().min(1).max(720).optional().default(168),
    })
    .strict();

export const volunteerRegisterSchema = z
    .object({
        name: z.string().trim().min(2).max(100),
        email: z.string().trim().email().toLowerCase(),
        password: z.string().min(8).max(72),
        phone: z
            .string()
            .trim()
            .regex(/^\+?[1-9]\d{6,14}$/, 'Invalid phone number'),
        inviteToken: z.string().trim().min(16).max(128),
        skills: z
            .array(z.string().trim().min(1).max(60))
            .max(20)
            .optional()
            .default([]),
        equipment: z
            .array(z.string().trim().min(1).max(50))
            .max(20)
            .optional()
            .default([]),
        declaredCapacity: capacityRecordSchema.optional(),
        location: locationInputSchema,
        locationText: z.string().trim().max(300).optional().default(''),
    })
    .strict();

export const volunteerLoginSchema = z
    .object({
        email: z.string().trim().email().toLowerCase(),
        password: z.string().min(1),
    })
    .strict();

export const updateVolunteerProfileSchema = z
    .object({
        name: z.string().trim().min(2).max(100).optional(),
        phone: z
            .string()
            .trim()
            .regex(/^\+?[1-9]\d{6,14}$/, 'Invalid phone number')
            .optional(),
        skills: z
            .array(z.string().trim().min(1).max(60))
            .max(20)
            .optional(),
        equipment: z
            .array(z.string().trim().min(1).max(50))
            .max(20)
            .optional(),
        declaredCapacity: capacityRecordSchema.nullable().optional(),
        location: locationInputSchema.optional(),
        locationText: z.string().trim().max(300).optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
        message: 'At least one profile field is required',
    });

export const updateVolunteerAvailabilitySchema = z
    .object({
        availability: z.enum(['available', 'busy', 'offline']),
    })
    .strict();

export const verifyVolunteerCapacitySchema = z
    .object({
        verifiedCapacity: capacityRecordSchema.nullable(),
    })
    .strict();

export const listOrgVolunteersQuerySchema = z
    .object({
        availability: z.enum(['available', 'busy', 'offline']).optional(),
        skill: z.string().trim().min(1).max(60).optional(),
        equipment: z.string().trim().min(1).max(60).optional(),
        search: z.string().trim().min(1).max(150).optional(),
        incidentId: objectIdSchema.optional(),
    })
    .strict();
