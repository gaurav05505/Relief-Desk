import { Router } from 'express';
import {
    configureDemoHandler,
    enterDemoCoordinatorHandler,
    getDemoStatusHandler,
    pauseDemoHandler,
    resetDemoHandler,
    resumeDemoHandler,
    startDemoHandler,
} from '../controller/demo.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';

const router = Router();

// Dev-only demo bootstrap (blocked in production unless ENABLE_DEMO_SIMULATION=true)
router.post('/enter-coordinator', enterDemoCoordinatorHandler);

// All simulation controls require coordinator/admin authorization
router.use(authenticate, authorize('admin', 'coordinator'));

router.get('/status', getDemoStatusHandler);
router.post('/start', startDemoHandler);
router.post('/pause', pauseDemoHandler);
router.post('/resume', resumeDemoHandler);
router.post('/reset', resetDemoHandler);
router.patch('/config', configureDemoHandler);

export default router;
