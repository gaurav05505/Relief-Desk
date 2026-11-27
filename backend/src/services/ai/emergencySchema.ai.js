import { z } from 'zod';

export const emergencySchema = z
    .object({
        situation: z.string().trim().min(1),

        category: z.enum([
            'flood',
            'fire',
            'medical',
            'earthquake',
            'cyclone',
            'landslide',
            'accident',
            'other',
        ]),

        number_of_people: z.number().int().min(0).nullable(),

        trapped: z.number().int().min(0).nullable().optional().default(null),

        injuries: z.number().int().min(0).nullable(),

        urgency: z.enum([
            'critical',
            'high',
            'medium',
            'low',
        ]),

        urgent_needs: z.array(z.string().trim().min(1)),

        location: z
            .object({
                mentioned: z.string().trim().min(1).nullable(),
                is_specific: z.boolean(),
                latitude: z.number().min(-90).max(90).nullable().optional().default(null),
                longitude: z.number().min(-180).max(180).nullable().optional().default(null),
                location_confidence: z
                    .enum(['high', 'medium', 'low', 'none'])
                    .optional()
                    .default('none'),
            })
            .strict()
            .refine(
                (loc) => loc.mentioned !== null || loc.is_specific === false,
                {
                    message: 'is_specific must be false when location.mentioned is null',
                    path: ['is_specific'],
                }
            )
            .refine(
                (loc) =>
                    (loc.latitude === null && loc.longitude === null) ||
                    (loc.latitude !== null && loc.longitude !== null),
                {
                    message: 'latitude and longitude must both be present or both be null',
                    path: ['latitude'],
                }
            ),

        additional_info: z.string().trim().min(1).nullable().optional().default(null),

        summary: z.string().trim().min(1),

        confidence: z.number().min(0).max(1),
    })
    .strict();
