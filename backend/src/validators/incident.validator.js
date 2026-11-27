import { z } from 'zod';
import {
    INCIDENT_STATUSES,
    INCIDENT_TYPES,
    INCIDENT_URGENCIES,
} from '../models/Incident.model.js';

export const objectIdSchema = z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid MongoDB ObjectId');

export const listIncidentsQuerySchema = z
    .object({
        page: z.coerce.number().int().min(1).max(10000).optional().default(1),
        limit: z.coerce.number().int().min(1).max(100).optional().default(20),
        status: z.enum(INCIDENT_STATUSES).optional(),
        urgency: z.enum(INCIDENT_URGENCIES).optional(),
        category: z.enum(INCIDENT_TYPES).optional(),
        dateFrom: z
            .string()
            .trim()
            .min(1)
            .refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid dateFrom')
            .optional(),
        dateTo: z
            .string()
            .trim()
            .min(1)
            .refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid dateTo')
            .optional(),
        search: z.string().trim().min(1).max(200).optional(),
        sortBy: z
            .enum(['createdAt', 'urgency'])
            .optional()
            .default('createdAt'),
        sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
    })
    .strict()
    .refine(
        (query) => {
            if (query.dateFrom && query.dateTo) {
                return (
                    new Date(query.dateFrom).getTime() <=
                    new Date(query.dateTo).getTime()
                );
            }
            return true;
        },
        {
            message: 'dateFrom must be before or equal to dateTo',
            path: ['dateFrom'],
        }
    );

const coordinatesLocationSchema = z
    .object({
        coordinates: z.tuple([
            z.number().finite().min(-180).max(180),
            z.number().finite().min(-90).max(90),
        ]),
    })
    .strict();

const latLonLocationSchema = z
    .object({
        longitude: z.number().finite().min(-180).max(180),
        latitude: z.number().finite().min(-90).max(90),
    })
    .strict();

const verifiedCountSchema = z
    .object({
        verified: z.number().int().min(0).nullable(),
    })
    .strict();

const requiredResourceInputSchema = z
    .object({
        resource: z.string().trim().min(1).max(60),
        quantity: z.number().finite().min(0),
        unit: z.string().trim().min(1).max(30).optional(),
        priority: z.enum(INCIDENT_URGENCIES).optional(),
    })
    .strict();

export const updateIncidentSchema = z
    .object({
        title: z.string().trim().min(1).max(500).optional(),
        summary: z.string().trim().min(1).max(500).optional(),
        description: z.string().trim().max(5000).optional(),
        urgency: z.enum(INCIDENT_URGENCIES).optional(),
        category: z.enum(INCIDENT_TYPES).optional(),
        type: z.enum(INCIDENT_TYPES).optional(),
        requiredSkills: z
            .array(z.string().trim().min(1).max(60))
            .max(30)
            .optional(),
        requiredEquipment: z
            .array(z.string().trim().min(1).max(60))
            .max(30)
            .optional(),
        locationText: z.string().trim().max(500).optional(),
        location: z
            .union([coordinatesLocationSchema, latLonLocationSchema])
            .optional(),
        requiredResources: z
            .array(requiredResourceInputSchema)
            .max(30)
            .optional(),
        affectedCount: verifiedCountSchema.optional(),
        trappedCount: verifiedCountSchema.optional(),
        injuredCount: verifiedCountSchema.optional(),
    })
    .strict()
    .superRefine((data, ctx) => {
        if (Object.keys(data).length === 0) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'At least one updatable field is required',
            });
        }

        if (data.category && data.type && data.category !== data.type) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'category and type must match when both are provided',
                path: ['category'],
            });
        }

        if (data.title && data.summary && data.title !== data.summary) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'title and summary must match when both are provided',
                path: ['title'],
            });
        }
    });

export const reviewIncidentSchema = z
    .object({
        reviewStatus: z.enum([
            'approved',
            'reviewed',
            'needs_more_info',
            'rejected',
        ]),
        reason: z.string().trim().min(1).max(1000).optional(),
    })
    .strict()
    .superRefine((data, ctx) => {
        if (data.reviewStatus === 'rejected' && !data.reason) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'A reason is required when rejecting an incident',
                path: ['reason'],
            });
        }
    });

export const duplicateResolutionSchema = z
    .object({
        decision: z.enum(['confirm_duplicate', 'separate']),
        canonicalIncidentId: objectIdSchema.optional(),
        reason: z.string().trim().min(1).max(1000).optional(),
    })
    .strict()
    .superRefine((data, ctx) => {
        if (
            data.decision === 'confirm_duplicate' &&
            !data.canonicalIncidentId
        ) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message:
                    'canonicalIncidentId is required when confirming a duplicate',
                path: ['canonicalIncidentId'],
            });
        }
    });

export const updateIncidentStatusSchema = z
    .object({
        status: z.enum(INCIDENT_STATUSES),
        reason: z.string().trim().min(1).max(1000).optional(),
    })
    .strict()
    .superRefine((data, ctx) => {
        if (data.status === 'rejected' && !data.reason) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'A reason is required when rejecting an incident',
                path: ['reason'],
            });
        }
    });
