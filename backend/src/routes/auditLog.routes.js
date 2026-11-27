import { Router } from 'express';
import {
    getAuditLogByIdHandler,
    getEntityAuditHistoryHandler,
    listAuditLogsHandler,
} from '../controller/auditLog.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate, authorize('admin', 'coordinator'));

router.get('/', listAuditLogsHandler);
router.get('/entity/:entityType/:entityId', getEntityAuditHistoryHandler);
router.get('/:auditLogId', getAuditLogByIdHandler);

export default router;
