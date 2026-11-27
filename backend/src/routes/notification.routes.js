import { Router } from 'express';
import {
    getNotificationByIdHandler,
    getUnreadNotificationCountHandler,
    listNotificationsHandler,
    markAllNotificationsAsReadHandler,
    markNotificationAsReadHandler,
} from '../controller/notification.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { createRateLimiter } from '../middleware/rateLimit.middleware.js';

const router = Router();
const notificationRateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 120,
});

router.use(
    authenticate,
    authorize('admin', 'coordinator', 'volunteer'),
    notificationRateLimiter
);

router.get('/', listNotificationsHandler);
router.get('/unread-count', getUnreadNotificationCountHandler);
router.patch('/read-all', markAllNotificationsAsReadHandler);
router.get('/:notificationId', getNotificationByIdHandler);
router.patch('/:notificationId/read', markNotificationAsReadHandler);

export default router;
