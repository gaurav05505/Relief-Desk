import { z } from 'zod';

export const createVolunteerInviteSchema = z
    .object({
        orgId: z
            .string()
            .trim()
            .regex(/^[0-9a-fA-F]{24}$/, 'Invalid organization ID'),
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
        equipment: z
            .array(z.string().trim().min(1).max(50))
            .max(20)
            .optional()
            .default([]),
        location: z
            .object({
                longitude: z.number().min(-180).max(180),
                latitude: z.number().min(-90).max(90),
            })
            .strict(),
    })
    .strict();

export const volunteerLoginSchema = z
    .object({
        email: z.string().trim().email().toLowerCase(),
        password: z.string().min(1),
    })
    .strict();
