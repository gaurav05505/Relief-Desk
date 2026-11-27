import { z } from 'zod';
import {
    NOTIFICATION_PRIORITIES,
    NOTIFICATION_TYPES,
} from '../models/Notification.model.js';

export const notificationIdSchema = z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid MongoDB ObjectId');

const booleanQueryParamSchema = z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((val) => val === true || val === 'true');

export const listNotificationsQuerySchema = z
    .object({
        page: z.coerce.number().int().min(1).max(10000).optional().default(1),
        limit: z.coerce.number().int().min(1).max(100).optional().default(20),
        unreadOnly: booleanQueryParamSchema.optional().default(false),
        type: z.enum(NOTIFICATION_TYPES).optional(),
        priority: z.enum(NOTIFICATION_PRIORITIES).optional(),
        sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
    })
    .strict();

export const markAllReadSchema = z
    .object({
        type: z.enum(NOTIFICATION_TYPES).optional(),
        priority: z.enum(NOTIFICATION_PRIORITIES).optional(),
    })
    .strict();
