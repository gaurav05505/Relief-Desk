import genToken from '../utils/generateToken.util.js';
import {
    ensureDemoOrganization,
    isDemoEnvironmentEnabled,
} from '../services/demo/demoSeed.service.js';
import {
    getSimulationStatus,
    pauseSimulation,
    resetSimulation,
    resumeSimulation,
    startSimulation,
    updateSimulationConfig,
} from '../services/demo/simulation.service.js';

const ensureDemoAllowed = (res) => {
    if (!isDemoEnvironmentEnabled()) {
        res.status(403).json({
            success: false,
            message: 'Demo simulation is disabled in production',
        });
        return false;
    }
    return true;
};

export const getDemoStatusHandler = async (req, res) => {
    if (!ensureDemoAllowed(res)) return;
    return res.status(200).json({
        success: true,
        data: getSimulationStatus(),
    });
};

export const startDemoHandler = async (req, res) => {
    if (!ensureDemoAllowed(res)) return;
    try {
        const data = await startSimulation();
        return res.status(200).json({
            success: true,
            message: 'Live demo simulation started',
            data,
        });
    } catch (error) {
        return res.status(error?.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to start simulation',
        });
    }
};

export const pauseDemoHandler = async (req, res) => {
    if (!ensureDemoAllowed(res)) return;
    return res.status(200).json({
        success: true,
        message: 'Live demo simulation paused',
        data: pauseSimulation(),
    });
};

export const resumeDemoHandler = async (req, res) => {
    if (!ensureDemoAllowed(res)) return;
    return res.status(200).json({
        success: true,
        message: 'Live demo simulation resumed',
        data: resumeSimulation(),
    });
};

export const resetDemoHandler = async (req, res) => {
    if (!ensureDemoAllowed(res)) return;
    try {
        const data = await resetSimulation();
        return res.status(200).json({
            success: true,
            message: 'Demo organization reset cleanly',
            data,
        });
    } catch (error) {
        return res.status(error?.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to reset demo simulation',
        });
    }
};

export const configureDemoHandler = async (req, res) => {
    if (!ensureDemoAllowed(res)) return;
    const { responseDelayMs, rejectFirstOffer } = req.body || {};
    const data = updateSimulationConfig({
        ...(typeof responseDelayMs === 'number' ? { responseDelayMs } : {}),
        ...(typeof rejectFirstOffer === 'boolean' ? { rejectFirstOffer } : {}),
    });
    return res.status(200).json({
        success: true,
        message: 'Simulation configuration updated',
        data,
    });
};

/**
 * Dev-only convenience endpoint to seed the Demo NGO and obtain a Demo Coordinator JWT
 * without exposing or modifying any real organization.
 */
export const enterDemoCoordinatorHandler = async (req, res) => {
    if (!ensureDemoAllowed(res)) return;
    try {
        const { organization, coordinator } = await ensureDemoOrganization();
        const status = await startSimulation();
        const token = genToken(coordinator);

        return res.status(200).json({
            success: true,
            token,
            user: {
                id: coordinator._id,
                name: coordinator.name,
                email: coordinator.email,
                role: coordinator.role,
                orgIds: coordinator.orgIds,
                isSimulated: true,
            },
            organization: {
                id: organization._id,
                name: organization.name,
                slug: organization.slug,
                region: organization.region,
                isDemo: true,
            },
            simulation: status,
        });
    } catch (error) {
        return res.status(error?.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to initialize demo session',
        });
    }
};
