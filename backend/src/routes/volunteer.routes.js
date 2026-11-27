import { Router } from 'express';
import {
    authenticate,
    authorize,
    requireOrgAccess,
} from '../middleware/auth.middleware.js';
import {
    createVolunteerInvitation,
    getOrgVolunteerById,
    getVolunteerProfile,
    listOrgVolunteers,
    listVolunteerInvitations,
    loginVolunteer,
    registerVolunteer,
    revokeVolunteerInvitation,
    updateVolunteerAvailability,
    updateVolunteerProfile,
    verifyVolunteerCapacity,
} from '../controller/volunteer.controller.js';

const router = Router();

// Coordinator invitation & directory management
router.post(
    '/invitations',
    authenticate,
    authorize('admin', 'coordinator'),
    requireOrgAccess('orgId'),
    createVolunteerInvitation
);
router.get(
    '/invitations',
    authenticate,
    authorize('admin', 'coordinator'),
    listVolunteerInvitations
);
router.patch(
    '/invitations/:invitationId/revoke',
    authenticate,
    authorize('admin', 'coordinator'),
    revokeVolunteerInvitation
);

// Volunteer self-service authentication & profile
router.post('/register', registerVolunteer);
router.post('/login', loginVolunteer);
router.get('/me', authenticate, authorize('volunteer'), getVolunteerProfile);
router.patch('/me', authenticate, authorize('volunteer'), updateVolunteerProfile);
router.patch(
    '/me/availability',
    authenticate,
    authorize('volunteer'),
    updateVolunteerAvailability
);

// Coordinator-only organization volunteer directory & verified capacity
router.get(
    '/',
    authenticate,
    authorize('admin', 'coordinator'),
    listOrgVolunteers
);
router.get(
    '/:volunteerId',
    authenticate,
    authorize('admin', 'coordinator'),
    getOrgVolunteerById
);
router.patch(
    '/:volunteerId/verified-capacity',
    authenticate,
    authorize('admin', 'coordinator'),
    verifyVolunteerCapacity
);

export default router;
