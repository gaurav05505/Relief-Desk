import jwt from 'jsonwebtoken';
import User from '../models/User.model.js';

export const authenticate = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({
                success: false,
                message: 'Authentication required',
            });
        }

        const token = authHeader.split(' ')[1];
        if (!token) {
            return res.status(401).json({
                success: false,
                message: 'Authentication required',
            });
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        const user = await User.findById(decoded.userId).select('-passwordHash');
        if (!user) {
            return res.status(401).json({
                success: false,
                message: 'Invalid token: user not found',
            });
        }

        req.user = user;
        return next();
    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({
                success: false,
                message: 'Token expired',
            });
        }

        if (error.name === 'JsonWebTokenError') {
            return res.status(401).json({
                success: false,
                message: 'Invalid token',
            });
        }

        console.error('Authentication middleware error:', error);
        return res.status(500).json({
            success: false,
            message: 'Authentication failed',
        });
    }
};

export const authorize = (...allowedRoles) => {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: 'Authentication required',
            });
        }

        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: 'Forbidden: insufficient permissions',
            });
        }

        return next();
    };
};

export const requireOrgAccess = (key = 'orgId') => {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: 'Authentication required',
            });
        }

        const orgId =
            req.params?.[key] ||
            req.body?.[key] ||
            req.query?.[key] ||
            req.headers['x-org-id'];

        if (!orgId) {
            return res.status(400).json({
                success: false,
                message: `${key} is required`,
            });
        }

        const hasAccess = req.user.orgIds.some(
            (id) => id.toString() === orgId.toString()
        );

        if (!hasAccess) {
            return res.status(403).json({
                success: false,
                message: 'Forbidden: no access to this organization',
            });
        }

        req.orgId = orgId;
        return next();
    };
};
