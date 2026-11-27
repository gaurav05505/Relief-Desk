import { Router } from 'express';
import {
    authenticate,
    authorize,
    requireOrgAccess,
} from '../middleware/auth.middleware.js';
import {
    createVolunteerInvitation,
    registerVolunteer,
    loginVolunteer,
    getVolunteerProfile,
} from '../controller/volunteer.controller.js';

const router = Router();

router.post(
    '/invitations',
    authenticate,
    authorize('admin', 'coordinator'),
    requireOrgAccess('orgId'),
    createVolunteerInvitation
);
router.post('/register', registerVolunteer);
router.post('/login', loginVolunteer);
router.get('/me', authenticate, authorize('volunteer'), getVolunteerProfile);

export default router;
