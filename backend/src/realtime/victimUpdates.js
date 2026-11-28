import Message from '../models/Message.model.js';
import Organization from '../models/Organization.model.js';
import { emitToVictimSession } from './socket.js';

export const toGeoPointObject = (coordinates) =>
    Array.isArray(coordinates) &&
    coordinates.length >= 2 &&
    typeof coordinates[0] === 'number' &&
    typeof coordinates[1] === 'number'
        ? { longitude: coordinates[0], latitude: coordinates[1] }
        : null;

/**
 * Emits real-time `victim:status` updates to every victim session linked to an incident.
 * Skips Demo NGO organizations when `skipIfDemo` is true so `simulation.service.js`
 * retains exclusive control over timed demo stage emissions.
 */
export const emitVictimIncidentUpdate = async ({
    incidentId,
    orgId = null,
    type = 'processing',
    stage,
    text,
    assignmentId = null,
    volunteerName = null,
    incidentLocation = null,
    responderLocation = null,
    etaMinutes = null,
    skipIfDemo = true,
}) => {
    if (!incidentId || !text) return;

    try {
        if (skipIfDemo && orgId) {
            const org = await Organization.findById(orgId).select('isDemo').lean();
            if (org?.isDemo) return;
        }

        const msgs = await Message.find({
            incidentId,
            sessionId: { $ne: null },
        })
            .select('sessionId')
            .lean();

        const sessionIds = [
            ...new Set(msgs.map((m) => m.sessionId).filter(Boolean)),
        ];
        if (sessionIds.length === 0) return;

        const payload = {
            id: `${stage || type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            type,
            stage,
            text,
            timestamp: new Date().toISOString(),
            incidentId: incidentId.toString(),
            ...(assignmentId ? { assignmentId: assignmentId.toString() } : {}),
            ...(volunteerName ? { volunteerName } : {}),
            ...(incidentLocation ? { incidentLocation } : {}),
            ...(responderLocation ? { responderLocation } : {}),
            ...(etaMinutes !== null && etaMinutes !== undefined ? { etaMinutes } : {}),
        };

        for (const sessionId of sessionIds) {
            emitToVictimSession({
                sessionId,
                event: 'victim:status',
                payload,
            });
        }
    } catch {
        // Non-critical realtime update
    }
};
