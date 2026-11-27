import User from '../models/User.model.js';
import Organization from '../models/Organization.model.js';

import bcrypt from 'bcryptjs';
import genToken from '../utils/generateToken.util.js';

import { registerSchema, loginSchema } from '../validators/auth.validator.js';
import { AUDIT_ACTIONS } from '../models/AuditLog.model.js';
import { createAuditLog } from '../services/audit/auditLog.service.js';

export const register = async(req , res ) => {
    try {
        
        const result = registerSchema.safeParse(req.body); 

        if(!result.success){
            return res.status(400).json({
                success: false, 
                message: "Invalid registration data",
                errors: result.error.flatten(), 
            })
        }

        const {name , email , password , organizationName , organizationSlug , region } = result.data; 

        const existingUser = await User.findOne({email}); 

        if(existingUser){
            return res.status(409).json({
                success: false,
                message: "Email already registered"
            })
        }

        const exsistingOrganizaion = await Organization.findOne({
            slug : organizationSlug
        })

        if(exsistingOrganizaion){
            return res.status(409).json({
                success: false,
                message: "Organization slug already exists"
            })
        }

        const passwordHash = await bcrypt.hash(password , 12 ); 

        const organization = await Organization.create({
             name: organizationName,
            slug: organizationSlug,
            region,
            type: "NGO",
            mapCenter: {
                type: "Point",
                coordinates: [0, 0]
            }
        })

        const user = await User.create({
            name, 
            email, 
            passwordHash, 
            role: "admin", 
            orgIds: [organization._id]
        })

        await createAuditLog(
            {
                orgId: organization._id,
                actorId: user._id,
                actorRole: user.role,
                actorType: 'user',
                action: AUDIT_ACTIONS.USER_REGISTERED,
                entityType: 'authentication',
                entityId: user._id,
                description: `Admin user registered for organization ${organization.slug}`,
                changes: {
                    before: null,
                    after: {
                        role: user.role,
                        organizationSlug: organization.slug,
                        region: organization.region,
                    },
                },
                requestContext: req.requestContext,
            },
            { critical: true }
        );

        const token = genToken(user); 

        return res.status(201).json({
            success: true,
            message: "Registration successful",

            token,

            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                orgIds: user.orgIds
            },

            organization: {
                id: organization._id,
                name: organization.name,
                slug: organization.slug
            }
        });



    } catch (error) {
        console.error("Registration error:", error);

        return res.status(500).json({
            success: false,
            message: "Registration failed"
        });
    }
}

export const login = async (req, res) => {
    try {
        const result = loginSchema.safeParse(req.body);

        if (!result.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid login data",
                errors: result.error.flatten(),
            });
        }

        const { email, password } = result.data;

        const user = await User.findOne({ email });
        if (!user) {
            await createAuditLog(
                {
                    orgId: null,
                    actorId: null,
                    actorRole: 'system',
                    actorType: 'system',
                    action: AUDIT_ACTIONS.USER_LOGIN_FAILED,
                    entityType: 'authentication',
                    entityId: null,
                    description: 'Failed login attempt for unknown account',
                    requestContext: req.requestContext,
                    metadata: { reason: 'user_not_found' },
                },
                { critical: false }
            );
            return res.status(401).json({
                success: false,
                message: "Invalid email or password",
            });
        }

        const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
        if (!isPasswordValid) {
            await createAuditLog(
                {
                    orgId: user.orgIds?.[0] || null,
                    actorId: user._id,
                    actorRole: user.role,
                    actorType: 'user',
                    action: AUDIT_ACTIONS.USER_LOGIN_FAILED,
                    entityType: 'authentication',
                    entityId: user._id,
                    description: 'Failed login attempt due to invalid credentials',
                    requestContext: req.requestContext,
                    metadata: { reason: 'invalid_password' },
                },
                { critical: false }
            );
            return res.status(401).json({
                success: false,
                message: "Invalid email or password",
            });
        }

        await createAuditLog(
            {
                orgId: user.orgIds?.[0] || null,
                actorId: user._id,
                actorRole: user.role,
                actorType: 'user',
                action: AUDIT_ACTIONS.USER_LOGIN,
                entityType: 'authentication',
                entityId: user._id,
                description: `User ${user.role} logged in`,
                requestContext: req.requestContext,
            },
            { critical: false }
        );

        const token = genToken(user);

        return res.status(200).json({
            success: true,
            message: "Login successful",
            token,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                orgIds: user.orgIds,
            },
        });
    } catch (error) {
        console.error("Login error:", error);

        return res.status(500).json({
            success: false,
            message: "Login failed",
        });
    }
};

export const getMe = async (req, res) => {
    return res.status(200).json({
        success: true,
        user: {
            id: req.user._id,
            name: req.user.name,
            email: req.user.email,
            role: req.user.role,
            orgIds: req.user.orgIds,
        },
    });
};