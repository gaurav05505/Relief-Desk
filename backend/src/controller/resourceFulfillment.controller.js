import {
    cancelResourceFulfillment,
    createResourceFulfillment,
    getResourceFulfillmentById,
    listResourceFulfillments,
    rejectResourceFulfillment,
    verifyResourceFulfillment,
} from '../services/incident/resourceFulfillment.service.js';
import {
    cancelFulfillmentSchema,
    createFulfillmentSchema,
    listFulfillmentsQuerySchema,
    rejectFulfillmentSchema,
    verifyFulfillmentSchema,
} from '../validators/resourceFulfillment.validator.js';

export const createResourceFulfillmentHandler = async (req, res, next) => {
    try {
        const parsed = createFulfillmentSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid resource fulfillment payload',
                errors: parsed.error.flatten(),
            });
        }

        const headerIdempotencyKey =
            typeof req.headers['idempotency-key'] === 'string'
                ? req.headers['idempotency-key']
                : null;

        const fulfillment = await createResourceFulfillment({
            incidentId: req.params.incidentId,
            user: req.user,
            payload: parsed.data,
            headerIdempotencyKey,
            requestContext: req.requestContext,
        });

        return res.status(201).json({
            success: true,
            message: 'Resource fulfillment reported',
            data: fulfillment,
        });
    } catch (error) {
        return next(error);
    }
};

export const listResourceFulfillmentsHandler = async (req, res, next) => {
    try {
        const parsed = listFulfillmentsQuerySchema.safeParse(req.query);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid fulfillment query parameters',
                errors: parsed.error.flatten(),
            });
        }

        const result = await listResourceFulfillments({
            incidentId: req.params.incidentId,
            user: req.user,
            query: parsed.data,
        });

        return res.status(200).json({
            success: true,
            data: result.fulfillments,
            pagination: result.pagination,
        });
    } catch (error) {
        return next(error);
    }
};

export const getResourceFulfillmentByIdHandler = async (req, res, next) => {
    try {
        const fulfillment = await getResourceFulfillmentById({
            incidentId: req.params.incidentId,
            fulfillmentId: req.params.fulfillmentId,
            user: req.user,
        });

        return res.status(200).json({
            success: true,
            data: fulfillment,
        });
    } catch (error) {
        return next(error);
    }
};

export const verifyResourceFulfillmentHandler = async (req, res, next) => {
    try {
        const parsed = verifyFulfillmentSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid verification payload',
                errors: parsed.error.flatten(),
            });
        }

        const result = await verifyResourceFulfillment({
            incidentId: req.params.incidentId,
            fulfillmentId: req.params.fulfillmentId,
            user: req.user,
            requestContext: req.requestContext,
        });

        return res.status(200).json({
            success: true,
            message: 'Resource fulfillment verified',
            data: result.fulfillment,
            incidentResources: result.incidentResources,
        });
    } catch (error) {
        return next(error);
    }
};

export const rejectResourceFulfillmentHandler = async (req, res, next) => {
    try {
        const parsed = rejectFulfillmentSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid rejection payload',
                errors: parsed.error.flatten(),
            });
        }

        const fulfillment = await rejectResourceFulfillment({
            incidentId: req.params.incidentId,
            fulfillmentId: req.params.fulfillmentId,
            user: req.user,
            payload: parsed.data,
            requestContext: req.requestContext,
        });

        return res.status(200).json({
            success: true,
            message: 'Resource fulfillment rejected',
            data: fulfillment,
        });
    } catch (error) {
        return next(error);
    }
};

export const cancelResourceFulfillmentHandler = async (req, res, next) => {
    try {
        const parsed = cancelFulfillmentSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid cancellation payload',
                errors: parsed.error.flatten(),
            });
        }

        const fulfillment = await cancelResourceFulfillment({
            incidentId: req.params.incidentId,
            fulfillmentId: req.params.fulfillmentId,
            user: req.user,
            payload: parsed.data,
            requestContext: req.requestContext,
        });

        return res.status(200).json({
            success: true,
            message: 'Resource fulfillment cancelled',
            data: fulfillment,
        });
    } catch (error) {
        return next(error);
    }
};
