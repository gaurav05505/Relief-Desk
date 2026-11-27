import { z } from 'zod';
import { ASSIGNMENT_STATUSES } from '../models/Assignment.model.js';

const objectIdSchema = z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid MongoDB ObjectId');

export const createAssignmentSchema = z
    .object({
        incidentId: objectIdSchema,
        volunteerId: objectIdSchema,
    })
    .strict();

export const respondAssignmentSchema = z
    .object({
        action: z.enum(['accept', 'reject']),
        rejectionReason: z.string().trim().min(1).max(500).optional(),
    })
    .strict();

export const completeAssignmentSchema = z
    .object({
        verifiedRescuedCount: z.number().int().min(0).optional(),
        verifiedFulfilledResources: z
            .array(
                z
                    .object({
                        resource: z.string().trim().min(1).max(60),
                        quantity: z.number().min(0),
                        unit: z.string().trim().min(1).max(30).optional(),
                    })
                    .strict()
            )
            .max(20)
            .optional(),
    })
    .strict();

export const cancelAssignmentSchema = z
    .object({
        cancellationReason: z.string().trim().min(1).max(500).optional(),
    })
    .strict();

export const volunteerAssignmentsQuerySchema = z
    .object({
        status: z.enum(ASSIGNMENT_STATUSES).optional(),
    })
    .strict();
