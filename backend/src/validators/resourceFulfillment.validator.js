import { z } from 'zod';
import {
    FULFILLMENT_SOURCE_TYPES,
    FULFILLMENT_STATUSES,
} from '../models/ResourceFulfillment.model.js';

export const objectIdSchema = z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid MongoDB ObjectId');

export const createFulfillmentSchema = z
    .object({
        resourceType: z
            .string()
            .trim()
            .min(1, 'Resource type is required')
            .max(60)
            .regex(/^[a-zA-Z0-9_\-\s]+$/, 'Invalid resource type'),
        quantity: z
            .number()
            .finite()
            .positive('Quantity must be greater than 0'),
        unit: z.string().trim().min(1).max(30).optional().default('units'),
        assignmentId: objectIdSchema.optional(),
        sourceType: z.enum(FULFILLMENT_SOURCE_TYPES).optional(),
        notes: z.string().trim().min(1).max(1000).optional(),
        idempotencyKey: z.string().trim().min(1).max(200).optional(),
    })
    .strict();

export const listFulfillmentsQuerySchema = z
    .object({
        page: z.coerce.number().int().min(1).max(10000).optional().default(1),
        limit: z.coerce.number().int().min(1).max(100).optional().default(20),
        status: z.enum(FULFILLMENT_STATUSES).optional(),
        resourceType: z.string().trim().min(1).max(60).optional(),
        sortBy: z
            .enum(['createdAt', 'quantity', 'verifiedAt'])
            .optional()
            .default('createdAt'),
        sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
    })
    .strict();

export const verifyFulfillmentSchema = z.object({}).strict();

export const rejectFulfillmentSchema = z
    .object({
        rejectionReason: z
            .string()
            .trim()
            .min(1, 'Rejection reason is required')
            .max(1000),
    })
    .strict();

export const cancelFulfillmentSchema = z
    .object({
        cancellationReason: z.string().trim().min(1).max(1000).optional(),
    })
    .strict();
