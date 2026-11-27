import { Router } from 'express';
import {
    cancelResourceFulfillmentHandler,
    createResourceFulfillmentHandler,
    getResourceFulfillmentByIdHandler,
    listResourceFulfillmentsHandler,
    rejectResourceFulfillmentHandler,
    verifyResourceFulfillmentHandler,
} from '../controller/resourceFulfillment.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';

const router = Router({ mergeParams: true });

router.post(
    '/',
    authenticate,
    authorize('admin', 'coordinator', 'volunteer'),
    createResourceFulfillmentHandler
);

router.get(
    '/',
    authenticate,
    authorize('admin', 'coordinator', 'volunteer'),
    listResourceFulfillmentsHandler
);

router.get(
    '/:fulfillmentId',
    authenticate,
    authorize('admin', 'coordinator', 'volunteer'),
    getResourceFulfillmentByIdHandler
);

router.patch(
    '/:fulfillmentId/verify',
    authenticate,
    authorize('admin', 'coordinator'),
    verifyResourceFulfillmentHandler
);

router.patch(
    '/:fulfillmentId/reject',
    authenticate,
    authorize('admin', 'coordinator'),
    rejectResourceFulfillmentHandler
);

router.patch(
    '/:fulfillmentId/cancel',
    authenticate,
    authorize('admin', 'coordinator', 'volunteer'),
    cancelResourceFulfillmentHandler
);

export default router;
