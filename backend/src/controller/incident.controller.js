import {
    getIncidentById,
    listIncidents,
    resolveDuplicateIncident,
    reviewIncident,
    updateIncident,
    updateIncidentStatus,
} from '../services/incident/incidentManagement.service.js';
import {
    duplicateResolutionSchema,
    listIncidentsQuerySchema,
    reviewIncidentSchema,
    updateIncidentSchema,
    updateIncidentStatusSchema,
} from '../validators/incident.validator.js';

export const listIncidentsHandler = async (req, res, next) => {
    try {
        const parsed = listIncidentsQuerySchema.safeParse(req.query);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid incident query parameters',
                errors: parsed.error.flatten(),
            });
        }

        const result = await listIncidents({
            user: req.user,
            query: parsed.data,
        });

        return res.status(200).json({
            success: true,
            data: result.incidents,
            pagination: result.pagination,
        });
    } catch (error) {
        return next(error);
    }
};

export const getIncidentByIdHandler = async (req, res, next) => {
    try {
        const incident = await getIncidentById({
            incidentId: req.params.incidentId,
            user: req.user,
        });

        return res.status(200).json({
            success: true,
            data: incident,
        });
    } catch (error) {
        return next(error);
    }
};

export const updateIncidentHandler = async (req, res, next) => {
    try {
        const parsed = updateIncidentSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid incident update payload',
                errors: parsed.error.flatten(),
            });
        }

        const incident = await updateIncident({
            incidentId: req.params.incidentId,
            user: req.user,
            payload: parsed.data,
            requestContext: req.requestContext,
        });

        return res.status(200).json({
            success: true,
            message: 'Incident updated',
            data: incident,
        });
    } catch (error) {
        return next(error);
    }
};

export const reviewIncidentHandler = async (req, res, next) => {
    try {
        const parsed = reviewIncidentSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid incident review payload',
                errors: parsed.error.flatten(),
            });
        }

        const incident = await reviewIncident({
            incidentId: req.params.incidentId,
            user: req.user,
            payload: parsed.data,
            requestContext: req.requestContext,
        });

        return res.status(200).json({
            success: true,
            message: `Incident review updated to '${incident.reviewStatus}'`,
            data: incident,
        });
    } catch (error) {
        return next(error);
    }
};

export const resolveDuplicateIncidentHandler = async (req, res, next) => {
    try {
        const parsed = duplicateResolutionSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid duplicate resolution payload',
                errors: parsed.error.flatten(),
            });
        }

        const incident = await resolveDuplicateIncident({
            incidentId: req.params.incidentId,
            user: req.user,
            payload: parsed.data,
            requestContext: req.requestContext,
        });

        return res.status(200).json({
            success: true,
            message: 'Incident duplicate resolution recorded',
            data: incident,
        });
    } catch (error) {
        return next(error);
    }
};

export const updateIncidentStatusHandler = async (req, res, next) => {
    try {
        const parsed = updateIncidentStatusSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid incident status payload',
                errors: parsed.error.flatten(),
            });
        }

        const incident = await updateIncidentStatus({
            incidentId: req.params.incidentId,
            user: req.user,
            payload: parsed.data,
            requestContext: req.requestContext,
        });

        return res.status(200).json({
            success: true,
            message: `Incident status updated to '${incident.status}'`,
            data: incident,
        });
    } catch (error) {
        return next(error);
    }
};
