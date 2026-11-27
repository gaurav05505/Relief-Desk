import { z } from 'zod';
import {
    AUDIT_ACTION_VALUES,
    AUDIT_ENTITY_TYPES,
    AUDIT_SOURCES,
} from '../models/AuditLog.model.js';

export const objectIdSchema = z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid MongoDB ObjectId');

export const listAuditLogsQuerySchema = z
    .object({
        page: z.coerce.number().int().min(1).max(10000).optional().default(1),
        limit: z.coerce.number().int().min(1).max(100).optional().default(20),
        action: z.enum(AUDIT_ACTION_VALUES).optional(),
        entityType: z.enum(AUDIT_ENTITY_TYPES).optional(),
        entityId: objectIdSchema.optional(),
        actorId: objectIdSchema.optional(),
        source: z.enum(AUDIT_SOURCES).optional(),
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
        sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
    })
    .strict()
    .refine(
        (q) => {
            if (q.dateFrom && q.dateTo) {
                return (
                    new Date(q.dateFrom).getTime() <=
                    new Date(q.dateTo).getTime()
                );
            }
            return true;
        },
        {
            message: 'dateFrom must be before or equal to dateTo',
            path: ['dateFrom'],
        }
    );

export const entityAuditHistoryQuerySchema = z
    .object({
        page: z.coerce.number().int().min(1).max(10000).optional().default(1),
        limit: z.coerce.number().int().min(1).max(100).optional().default(50),
        sortOrder: z.enum(['asc', 'desc']).optional().default('asc'),
    })
    .strict();

export const entityAuditParamsSchema = z
    .object({
        entityType: z.enum(AUDIT_ENTITY_TYPES),
        entityId: objectIdSchema,
    })
    .strict();
