export const errorHandler = (err, req, res, _next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        return res.status(400).json({
            success: false,
            message: 'Invalid JSON request body',
        });
    }

    if (err?.statusCode) {
        return res.status(err.statusCode).json({
            success: false,
            message: err.message,
        });
    }

    if (err?.name === 'CastError') {
        return res.status(400).json({
            success: false,
            message: `Invalid ${err.path || 'identifier'}`,
        });
    }

    if (err?.name === 'ValidationError') {
        return res.status(400).json({
            success: false,
            message: err.message || 'Validation failed',
        });
    }

    if (err?.code === 11000) {
        return res.status(409).json({
            success: false,
            message: 'Duplicate resource conflict',
        });
    }

    console.error('Unhandled error:', err?.message || err);
    return res.status(500).json({
        success: false,
        message: 'Internal server error',
    });
};
