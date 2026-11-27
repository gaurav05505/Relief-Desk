import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import {
    cancelAssignmentHandler,
    completeAssignmentHandler,
    createAssignmentHandler,
    getAssignmentByIdHandler,
    getIncidentAssignmentsHandler,
    getMyAssignmentsHandler,
    respondToAssignmentHandler,
    startAssignmentHandler,
} from '../controller/assignment.controller.js';

const router = Router();

router.post(
    '/',
    authenticate,
    authorize('admin', 'coordinator'),
    createAssignmentHandler
);

router.get(
    '/volunteer/me',
    authenticate,
    authorize('volunteer'),
    getMyAssignmentsHandler
);

router.get(
    '/incident/:incidentId',
    authenticate,
    authorize('admin', 'coordinator'),
    getIncidentAssignmentsHandler
);

router.get(
    '/:id',
    authenticate,
    authorize('admin', 'coordinator', 'volunteer'),
    getAssignmentByIdHandler
);

router.patch(
    '/:id/respond',
    authenticate,
    authorize('volunteer'),
    respondToAssignmentHandler
);

router.patch(
    '/:id/start',
    authenticate,
    authorize('volunteer'),
    startAssignmentHandler
);

router.patch(
    '/:id/complete',
    authenticate,
    authorize('volunteer'),
    completeAssignmentHandler
);

router.patch(
    '/:id/cancel',
    authenticate,
    authorize('admin', 'coordinator'),
    cancelAssignmentHandler
);

export default router;
