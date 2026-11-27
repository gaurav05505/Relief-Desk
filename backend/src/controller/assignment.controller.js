import {
    AssignmentError,
    cancelAssignment,
    completeAssignment,
    createAssignment,
    getAssignmentById,
    getAssignmentsByIncident,
    getAssignmentsForVolunteer,
    respondToAssignment,
    startAssignment,
} from '../services/assignment/assignment.service.js';
import {
    cancelAssignmentSchema,
    completeAssignmentSchema,
    createAssignmentSchema,
    respondAssignmentSchema,
    volunteerAssignmentsQuerySchema,
} from '../validators/assignment.validator.js';

const resolveCoordinatorOrgId = (req) => {
    const userOrgIds = req.user?.orgIds || [];
    if (userOrgIds.length === 0) {
        throw new AssignmentError(
            'Forbidden: user is not associated with any organization',
            403
        );
    }

    const headerOrgId = req.headers['x-org-id'];
    if (headerOrgId) {
        const hasAccess = userOrgIds.some(
            (id) => id.toString() === headerOrgId.toString()
        );
        if (!hasAccess) {
            throw new AssignmentError(
                'Forbidden: no access to this organization',
                403
            );
        }
        return headerOrgId;
    }

    if (userOrgIds.length === 1) {
        return userOrgIds[0];
    }

    throw new AssignmentError(
        'x-org-id header is required for multi-organization accounts',
        400
    );
};

export const createAssignmentHandler = async (req, res, next) => {
    try {
        const parsed = createAssignmentSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid assignment request',
                errors: parsed.error.flatten(),
            });
        }

        const orgId = resolveCoordinatorOrgId(req);

        const assignment = await createAssignment({
            incidentId: parsed.data.incidentId,
            volunteerId: parsed.data.volunteerId,
            coordinatorId: req.user._id,
            orgId,
            actorRole: req.user.role,
            requestContext: req.requestContext,
        });

        return res.status(201).json({
            success: true,
            message: 'Assignment created',
            data: assignment,
        });
    } catch (error) {
        return next(error);
    }
};

export const getAssignmentByIdHandler = async (req, res, next) => {
    try {
        const assignment = await getAssignmentById({
            assignmentId: req.params.id,
            user: req.user,
        });

        return res.status(200).json({
            success: true,
            data: assignment,
        });
    } catch (error) {
        return next(error);
    }
};

export const getIncidentAssignmentsHandler = async (req, res, next) => {
    try {
        const assignments = await getAssignmentsByIncident({
            incidentId: req.params.incidentId,
            orgIds: req.user.orgIds || [],
        });

        return res.status(200).json({
            success: true,
            count: assignments.length,
            data: assignments,
        });
    } catch (error) {
        return next(error);
    }
};

export const getMyAssignmentsHandler = async (req, res, next) => {
    try {
        const parsed = volunteerAssignmentsQuerySchema.safeParse(req.query);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid query parameters',
                errors: parsed.error.flatten(),
            });
        }

        const assignments = await getAssignmentsForVolunteer({
            userId: req.user._id,
            status: parsed.data.status || null,
        });

        return res.status(200).json({
            success: true,
            count: assignments.length,
            data: assignments,
        });
    } catch (error) {
        return next(error);
    }
};

export const respondToAssignmentHandler = async (req, res, next) => {
    try {
        const parsed = respondAssignmentSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid response payload',
                errors: parsed.error.flatten(),
            });
        }

        const assignment = await respondToAssignment({
            assignmentId: req.params.id,
            userId: req.user._id,
            action: parsed.data.action,
            rejectionReason: parsed.data.rejectionReason,
            requestContext: req.requestContext,
        });

        return res.status(200).json({
            success: true,
            message: `Assignment ${assignment.status}`,
            data: assignment,
        });
    } catch (error) {
        return next(error);
    }
};

export const startAssignmentHandler = async (req, res, next) => {
    try {
        const assignment = await startAssignment({
            assignmentId: req.params.id,
            userId: req.user._id,
            requestContext: req.requestContext,
        });

        return res.status(200).json({
            success: true,
            message: 'Assignment started',
            data: assignment,
        });
    } catch (error) {
        return next(error);
    }
};

export const completeAssignmentHandler = async (req, res, next) => {
    try {
        const body = req.body ?? {};
        const parsed = completeAssignmentSchema.safeParse(body);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid completion payload',
                errors: parsed.error.flatten(),
            });
        }

        const assignment = await completeAssignment({
            assignmentId: req.params.id,
            userId: req.user._id,
            verifiedRescuedCount: parsed.data.verifiedRescuedCount,
            verifiedFulfilledResources: parsed.data.verifiedFulfilledResources,
            requestContext: req.requestContext,
        });

        return res.status(200).json({
            success: true,
            message: 'Assignment completed',
            data: assignment,
        });
    } catch (error) {
        return next(error);
    }
};

export const cancelAssignmentHandler = async (req, res, next) => {
    try {
        const body = req.body ?? {};
        const parsed = cancelAssignmentSchema.safeParse(body);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid cancellation payload',
                errors: parsed.error.flatten(),
            });
        }

        const assignment = await cancelAssignment({
            assignmentId: req.params.id,
            orgIds: req.user.orgIds || [],
            coordinatorId: req.user._id,
            actorRole: req.user.role,
            cancellationReason: parsed.data.cancellationReason,
            requestContext: req.requestContext,
        });

        return res.status(200).json({
            success: true,
            message: 'Assignment cancelled',
            data: assignment,
        });
    } catch (error) {
        return next(error);
    }
};
