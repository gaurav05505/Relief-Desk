import {email, z} from 'zod'; 

export const registerSchema = z.object({
    name: z.string().trim().min(2).max(100), 
    email: z.string().trim().email().toLowerCase(),
    password: z.string().min(8).max(72), 
    organizationName: z.string().trim().min(2).max(150),
    organizationSlug: z.string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9-]+$/),

    region: z.string().trim().min(2).max(150)

})

export const loginSchema = z.object({
    email: z.string().trim().email().toLowerCase(),

    password: z.string().min(1)
})