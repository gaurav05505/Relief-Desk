import {
    getNotificationById,
    getUnreadNotificationCount,
    getUserNotifications,
    markAllNotificationsAsRead,
    markNotificationAsRead,
} from '../services/notification/notification.service.js';
import {
    listNotificationsQuerySchema,
    markAllReadSchema,
    notificationIdSchema,
} from '../validators/notification.validator.js';

export const listNotificationsHandler = async (req, res, next) => {
    try {
        const parsed = listNotificationsQuerySchema.safeParse(req.query);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid notification query parameters',
                errors: parsed.error.flatten(),
            });
        }

        const result = await getUserNotifications({
            user: req.user,
            query: parsed.data,
        });

        return res.status(200).json({
            success: true,
            data: result.notifications,
            pagination: result.pagination,
        });
    } catch (error) {
        return next(error);
    }
};

export const getUnreadNotificationCountHandler = async (req, res, next) => {
    try {
        const result = await getUnreadNotificationCount({ user: req.user });
        return res.status(200).json({
            success: true,
            data: result,
        });
    } catch (error) {
        return next(error);
    }
};

export const getNotificationByIdHandler = async (req, res, next) => {
    try {
        const idCheck = notificationIdSchema.safeParse(
            req.params.notificationId
        );
        if (!idCheck.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid notification ID',
            });
        }

        const notification = await getNotificationById({
            notificationId: idCheck.data,
            user: req.user,
        });

        return res.status(200).json({
            success: true,
            data: notification,
        });
    } catch (error) {
        return next(error);
    }
};

export const markNotificationAsReadHandler = async (req, res, next) => {
    try {
        const idCheck = notificationIdSchema.safeParse(
            req.params.notificationId
        );
        if (!idCheck.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid notification ID',
            });
        }

        const result = await markNotificationAsRead({
            notificationId: idCheck.data,
            user: req.user,
        });

        return res.status(200).json({
            success: true,
            message: 'Notification marked as read',
            data: result.notification,
            unreadCount: result.unreadCount,
        });
    } catch (error) {
        return next(error);
    }
};

export const markAllNotificationsAsReadHandler = async (req, res, next) => {
    try {
        const parsed = markAllReadSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                message: 'Invalid request body',
                errors: parsed.error.flatten(),
            });
        }

        const result = await markAllNotificationsAsRead({
            user: req.user,
            filters: parsed.data,
        });

        return res.status(200).json({
            success: true,
            message: 'Notifications marked as read',
            data: result,
        });
    } catch (error) {
        return next(error);
    }
};
