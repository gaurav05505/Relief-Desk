import { Router } from 'express';
import {
    getIncidentByIdHandler,
    listIncidentsHandler,
    resolveDuplicateIncidentHandler,
    reviewIncidentHandler,
    updateIncidentHandler,
    updateIncidentStatusHandler,
} from '../controller/incident.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate, authorize('admin', 'coordinator'));

router.get('/', listIncidentsHandler);
router.get('/:incidentId', getIncidentByIdHandler);
router.patch('/:incidentId', updateIncidentHandler);
router.patch('/:incidentId/review', reviewIncidentHandler);
router.patch(
    '/:incidentId/duplicate-resolution',
    resolveDuplicateIncidentHandler
);
router.patch('/:incidentId/status', updateIncidentStatusHandler);

export default router;
