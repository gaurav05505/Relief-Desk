import {
    getAuditLogById,
    getAuditLogs,
    getEntityAuditHistory,
} from '../services/audit/auditLog.service.js';
import {
    entityAuditHistoryQuerySchema,
    entityAuditParamsSchema,
    listAuditLogsQuerySchema,
    objectIdSchema,
} from '../validators/auditLog.validator.js';

export const listAuditLogsHandler = async (req, res, next) => {
    try {
        const parsed = listAuditLogsQuerySchema.safeParse(req.query);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid audit log query parameters',
                errors: parsed.error.flatten(),
            });
        }

        const result = await getAuditLogs({
            user: req.user,
            query: parsed.data,
        });

        return res.status(200).json({
            success: true,
            data: result.auditLogs,
            pagination: result.pagination,
        });
    } catch (error) {
        return next(error);
    }
};

export const getAuditLogByIdHandler = async (req, res, next) => {
    try {
        const idCheck = objectIdSchema.safeParse(req.params.auditLogId);
        if (!idCheck.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid audit log ID',
            });
        }

        const auditLog = await getAuditLogById({
            auditLogId: idCheck.data,
            user: req.user,
        });

        return res.status(200).json({
            success: true,
            data: auditLog,
        });
    } catch (error) {
        return next(error);
    }
};

export const getEntityAuditHistoryHandler = async (req, res, next) => {
    try {
        const paramsCheck = entityAuditParamsSchema.safeParse(req.params);
        if (!paramsCheck.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid entity type or entity ID',
                errors: paramsCheck.error.flatten(),
            });
        }

        const queryCheck = entityAuditHistoryQuerySchema.safeParse(req.query);
        if (!queryCheck.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid pagination or sort parameters',
                errors: queryCheck.error.flatten(),
            });
        }

        const result = await getEntityAuditHistory({
            entityType: paramsCheck.data.entityType,
            entityId: paramsCheck.data.entityId,
            user: req.user,
            query: queryCheck.data,
        });

        return res.status(200).json({
            success: true,
            data: result.auditLogs,
            pagination: result.pagination,
        });
    } catch (error) {
        return next(error);
    }
};
