import axios from 'axios';
import Assignment, {
    ACTIVE_ASSIGNMENT_STATUSES,
} from '../../models/Assignment.model.js';
import Incident from '../../models/Incident.model.js';
import Message from '../../models/Message.model.js';
import Volunteer from '../../models/Volunteer.model.js';
import emergencyQueue from '../../queues/emergency.queue.js';
import { emitToOrgRoom, emitToVictimSession } from '../../realtime/socket.js';
import {
    createAssignment,
    respondToAssignment,
    startAssignment,
    completeAssignment,
} from '../assignment/assignment.service.js';
import {
    reviewIncident,
    updateIncidentStatus,
} from '../incident/incidentManagement.service.js';
import {
    createResourceFulfillment,
    verifyResourceFulfillment,
} from '../incident/resourceFulfillment.service.js';
import {
    findEligibleOrgVolunteers,
    rankSuitableVolunteers,
} from '../incident/volunteerEstimation.service.js';
import {
    DEMO_ORG_SLUG,
    ensureDemoOrganization,
    getDemoVolunteerBaseSpec,
    isDemoEnvironmentEnabled,
    resetDemoOrganizationData,
} from './demoSeed.service.js';

const haversineMeters = (a, b) => {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length < 2 || b.length < 2) return 0;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371000;
    const dLat = toRad(b[1] - a[1]);
    const dLon = toRad(b[0] - a[0]);
    const sinLat = Math.sin(dLat / 2);
    const sinLon = Math.sin(dLon / 2);
    const h =
        sinLat * sinLat +
        Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * sinLon * sinLon;
    return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

const buildStraightWaypoints = (startCoords, destCoords, count = 12) => {
    const pts = [];
    for (let i = 1; i <= count; i += 1) {
        const t = (i / count) * 0.96;
        pts.push([
            Number((startCoords[0] + (destCoords[0] - startCoords[0]) * t).toFixed(6)),
            Number((startCoords[1] + (destCoords[1] - startCoords[1]) * t).toFixed(6)),
        ]);
    }
    return pts;
};

const fetchSimulatedRoadWaypoints = async (startCoords, destCoords, count = 12) => {
    try {
        const url = `https://router.project-osrm.org/route/v1/driving/${startCoords[0]},${startCoords[1]};${destCoords[0]},${destCoords[1]}?overview=full&geometries=geojson`;
        const res = await axios.get(url, { timeout: 3000 });
        const coords = res?.data?.routes?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length >= 4) {
            const maxIdx = Math.max(1, Math.floor((coords.length - 1) * 0.96));
            const sampled = [];
            for (let i = 1; i <= count; i += 1) {
                const idx = Math.min(
                    maxIdx,
                    Math.max(1, Math.round((i / count) * maxIdx))
                );
                const pt = coords[idx];
                sampled.push([Number(pt[0].toFixed(6)), Number(pt[1].toFixed(6))]);
            }
            return sampled;
        }
    } catch {
        // Fallback to straight-line interpolation if OSRM is unreachable
    }
    return buildStraightWaypoints(startCoords, destCoords, count);
};

const ensureRealisticDispatchLocation = async (volunteer, destCoords, orgId) => {
    if (!volunteer?._id) return volunteer?.location?.coordinates || [77.5015, 28.4744];
    const baseSpec = getDemoVolunteerBaseSpec(volunteer.phone);
    let coords = volunteer.location?.coordinates;

    if (!Array.isArray(coords) || coords.length < 2 || haversineMeters(coords, destCoords) < 600) {
        if (baseSpec?.location && haversineMeters(baseSpec.location, destCoords) >= 600) {
            coords = [...baseSpec.location];
        } else if (Array.isArray(destCoords) && destCoords.length >= 2) {
            coords = [
                Number((destCoords[0] + 0.0082).toFixed(6)),
                Number((destCoords[1] + 0.0052).toFixed(6)),
            ];
        } else {
            coords = baseSpec?.location ? [...baseSpec.location] : [77.5015, 28.4744];
        }

        await Volunteer.updateOne(
            { _id: volunteer._id },
            {
                $set: {
                    location: { type: 'Point', coordinates: coords },
                    locationUpdatedAt: new Date(),
                },
            }
        );
        volunteer.location = { type: 'Point', coordinates: coords };

        emitToOrgRoom({
            orgId,
            event: 'volunteer:location:updated',
            payload: {
                volunteerId: volunteer._id.toString(),
                name: volunteer.name,
                availability: volunteer.availability || 'busy',
                location: { type: 'Point', coordinates: coords },
                locationUpdatedAt: new Date().toISOString(),
                simulated: true,
            },
        });
    }

    return coords;
};

const MAX_EVENT_HISTORY = 200;

export const DEFAULT_STAGE_TIMINGS = {
    requestReceivedMs: 1000,
    aiProcessingMs: 4000,
    incidentCreatedMs: 2000,
    coordinatorReviewMs: 3000,
    volunteerAssignMs: 2000,
    volunteerAcceptMs: 5000,
    enRouteTotalMs: 18000,
    rescueCompleteMs: 10000,
    fulfillmentVerifyMs: 5000,
};

const activeIncidentRuns = new Set();

const simState = {
    status: 'idle', // 'idle' | 'running' | 'paused'
    responseDelayMs: 3000, // Base UI delay slider (3000ms = 1x presentation speed)
    rejectFirstOffer: false,
    runEpoch: 1,
    activeRuns: 0,
    demoOrgId: null,
    demoOrgSlug: DEMO_ORG_SLUG,
    stageTimings: { ...DEFAULT_STAGE_TIMINGS },
    events: [],
};

const getTimingScale = () => Math.max(0.05, simState.responseDelayMs / 3000);

const pushEvent = (stage, message, meta = {}) => {
    const entry = {
        id: `sim-evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        stage,
        message,
        simulated: true,
        timestamp: new Date().toISOString(),
        ...meta,
    };
    simState.events.unshift(entry);
    if (simState.events.length > MAX_EVENT_HISTORY) {
        simState.events.length = MAX_EVENT_HISTORY;
    }
    if (simState.demoOrgId) {
        emitToOrgRoom({
            orgId: simState.demoOrgId,
            event: 'demo:simulation:event',
            payload: entry,
        });
    }
    return entry;
};

export const emitVictimStage = ({
    sessionId,
    type = 'processing',
    stage,
    text,
    incidentId = null,
    assignmentId = null,
    volunteerName = null,
    incidentLocation = null,
    responderLocation = null,
    etaMinutes = null,
}) => {
    if (!sessionId) return;
    emitToVictimSession({
        sessionId,
        event: 'victim:status',
        payload: {
            id: `vstat-${stage}-${incidentId || 'msg'}-${Date.now()}`,
            type,
            stage,
            text,
            simulated: true,
            incidentId: incidentId ? incidentId.toString() : null,
            assignmentId: assignmentId ? assignmentId.toString() : null,
            volunteerName,
            incidentLocation,
            responderLocation,
            etaMinutes,
            timestamp: new Date().toISOString(),
        },
    });
};

const waitSimulationMs = async (epoch, baseMs) => {
    let remaining = Math.max(40, Math.round(baseMs * getTimingScale()));
    const slice = 120;

    while (remaining > 0) {
        if (epoch !== simState.runEpoch || simState.status === 'idle') {
            return false;
        }
        if (simState.status === 'paused') {
            await new Promise((r) => setTimeout(r, slice));
            continue;
        }
        const step = Math.min(slice, remaining);
        await new Promise((r) => setTimeout(r, step));
        remaining -= step;
    }

    return epoch === simState.runEpoch && simState.status !== 'idle';
};

export const getSimulationStatus = () => ({
    enabled: isDemoEnvironmentEnabled(),
    status: simState.status,
    responseDelayMs: simState.responseDelayMs,
    rejectFirstOffer: simState.rejectFirstOffer,
    activeRuns: simState.activeRuns,
    demoOrgId: simState.demoOrgId ? simState.demoOrgId.toString() : null,
    demoOrgSlug: simState.demoOrgSlug,
    stageTimings: simState.stageTimings,
    events: simState.events.slice(0, 60),
});

export const startSimulation = async () => {
    if (!isDemoEnvironmentEnabled()) {
        const err = new Error('Demo simulation is disabled in production');
        err.statusCode = 403;
        throw err;
    }
    const { organization, volunteers } = await ensureDemoOrganization();
    simState.demoOrgId = organization._id;
    simState.status = 'running';
    pushEvent(
        'simulation_started',
        `Live Demo Mode started for ${organization.name} with ${volunteers.length} simulated volunteers.`,
        { orgId: organization._id.toString() }
    );
    return getSimulationStatus();
};

export const pauseSimulation = () => {
    if (simState.status === 'running') {
        simState.status = 'paused';
        pushEvent('simulation_paused', 'Demo simulation paused.');
    }
    return getSimulationStatus();
};

export const resumeSimulation = () => {
    if (simState.status === 'paused') {
        simState.status = 'running';
        pushEvent('simulation_resumed', 'Demo simulation resumed.');
    }
    return getSimulationStatus();
};

export const updateSimulationConfig = ({
    responseDelayMs,
    rejectFirstOffer,
    stageTimings,
} = {}) => {
    if (typeof responseDelayMs === 'number' && Number.isFinite(responseDelayMs)) {
        simState.responseDelayMs = Math.min(
            15000,
            Math.max(150, Math.round(responseDelayMs))
        );
    }
    if (typeof rejectFirstOffer === 'boolean') {
        simState.rejectFirstOffer = rejectFirstOffer;
    }
    if (stageTimings && typeof stageTimings === 'object') {
        for (const key of Object.keys(DEFAULT_STAGE_TIMINGS)) {
            const val = stageTimings[key];
            if (typeof val === 'number' && Number.isFinite(val) && val >= 50 && val <= 60000) {
                simState.stageTimings[key] = Math.round(val);
            }
        }
    }
    pushEvent(
        'simulation_configured',
        `Simulation config updated (delay=${simState.responseDelayMs}ms, rejectFirstOffer=${simState.rejectFirstOffer}).`
    );
    return getSimulationStatus();
};

export const resetSimulation = async () => {
    if (!isDemoEnvironmentEnabled()) {
        const err = new Error('Demo simulation is disabled in production');
        err.statusCode = 403;
        throw err;
    }
    simState.runEpoch += 1;
    simState.status = 'idle';
    simState.events = [];
    activeIncidentRuns.clear();

    // Cancel any waiting/delayed BullMQ emergency jobs belonging to the Demo NGO
    try {
        const { organization } = await ensureDemoOrganization();
        const demoMsgIds = new Set(
            (await Message.find({ orgId: organization._id }).select('_id').lean()).map((m) =>
                m._id.toString()
            )
        );
        const queued = await emergencyQueue.getJobs(['waiting', 'delayed']);
        for (const job of queued) {
            if (demoMsgIds.has(String(job?.data?.messageId || ''))) {
                await job.remove().catch(() => {});
            }
        }
    } catch {
        // Non-fatal if Redis queue is unavailable
    }

    const { organization } = await resetDemoOrganizationData();
    simState.demoOrgId = organization._id;
    pushEvent(
        'simulation_reset',
        'Demo organization incidents, assignments, and volunteer positions reset.'
    );
    return getSimulationStatus();
};

export const isDemoSimulationRunningForOrg = (orgId) =>
    isDemoEnvironmentEnabled() &&
    simState.status === 'running' &&
    Boolean(orgId) &&
    Boolean(simState.demoOrgId) &&
    orgId.toString() === simState.demoOrgId.toString();

const pickSimulatedVolunteers = async ({ incident, orgId }) => {
    let ranked = [];
    try {
        const eligible = await findEligibleOrgVolunteers({ orgId });
        ranked = rankSuitableVolunteers({ incident, volunteers: eligible });
    } catch {
        ranked = [];
    }

    if (ranked.length > 0) {
        const ids = ranked.map((r) => r.volunteerId);
        const docs = await Volunteer.find({
            _id: { $in: ids },
            orgId,
            isSimulated: true,
            availability: 'available',
            activeAssignmentId: null,
        }).lean();
        const byId = new Map(docs.map((d) => [d._id.toString(), d]));
        const ordered = ids.map((id) => byId.get(id.toString())).filter(Boolean);
        if (ordered.length > 0) return ordered;
    }

    const fallbackDocs = await Volunteer.find({
        orgId,
        isSimulated: true,
        availability: 'available',
        activeAssignmentId: null,
    })
        .sort({ updatedAt: 1 })
        .lean();

    const reqSkills = new Set((incident.requiredSkills || []).map((s) => s.toLowerCase()));
    const reqEquip = new Set((incident.requiredEquipment || []).map((e) => e.toLowerCase()));

    return fallbackDocs
        .map((vol) => {
            const skillHits = (vol.skills || []).filter((s) => reqSkills.has(s.toLowerCase())).length;
            const equipHits = (vol.equipment || []).filter((e) => reqEquip.has(e.toLowerCase())).length;
            return { vol, score: skillHits * 2 + equipHits };
        })
        .sort((a, b) => b.score - a.score)
        .map((x) => x.vol);
};

const runDemoIncidentWorkflow = async ({
    incidentId,
    sessionId,
    orgId,
    messageCreatedAt = null,
}) => {
    const incKey = incidentId.toString();
    if (activeIncidentRuns.has(incKey)) {
        return;
    }
    activeIncidentRuns.add(incKey);

    const epoch = simState.runEpoch;
    simState.activeRuns += 1;

    try {
        const { organization, coordinator } = await ensureDemoOrganization();
        if (organization._id.toString() !== orgId.toString()) return;

        const reqCtx = {
            source: 'system',
            requestId: `demo-${incKey}-${Date.now()}`,
        };

        // Do not artificially pad AI processing if actual AI extraction already took >= configured min
        const elapsedMs = messageCreatedAt
            ? Math.max(0, Date.now() - new Date(messageCreatedAt).getTime())
            : 0;
        const aiRemainderMs = Math.max(
            0,
            Math.round(simState.stageTimings.aiProcessingMs * getTimingScale()) - elapsedMs
        );
        if (aiRemainderMs > 40) {
            let rem = aiRemainderMs;
            while (rem > 0) {
                if (epoch !== simState.runEpoch || simState.status === 'idle') return;
                if (simState.status === 'paused') {
                    await new Promise((r) => setTimeout(r, 120));
                    continue;
                }
                const s = Math.min(120, rem);
                await new Promise((r) => setTimeout(r, s));
                rem -= s;
            }
        }

        // Stage: Incident created
        emitVictimStage({
            sessionId,
            type: 'processing',
            stage: 'incident_created',
            text: 'Incident created.',
            incidentId,
        });
        if (!(await waitSimulationMs(epoch, simState.stageTimings.incidentCreatedMs))) return;

        // 1. Coordinator reviews & approves incident
        if (!(await waitSimulationMs(epoch, simState.stageTimings.coordinatorReviewMs))) return;
        let incident = await Incident.findById(incidentId).lean();
        if (!incident || incident.orgId.toString() !== orgId.toString()) return;

        const incidentLocObj =
            incident.location?.coordinates?.length === 2
                ? {
                      longitude: incident.location.coordinates[0],
                      latitude: incident.location.coordinates[1],
                  }
                : null;

        if (incident.reviewStatus !== 'approved') {
            incident = await reviewIncident({
                incidentId: incident._id.toString(),
                user: coordinator,
                payload: {
                    reviewStatus: 'approved',
                    reason: '[SIMULATED] Coordinator approved response',
                },
                requestContext: reqCtx,
            });
            pushEvent(
                'coordinator_reviewed',
                `Coordinator approved response for incident #${incKey.slice(-6).toUpperCase()}.`,
                { incidentId: incKey }
            );
            emitVictimStage({
                sessionId,
                type: 'processing',
                stage: 'coordinator_reviewed',
                text: 'Coordinator approved response.',
                incidentId: incident._id,
            });
        } else {
            pushEvent(
                'coordinator_reviewed',
                `Coordinator confirmed response for incident #${incKey.slice(-6).toUpperCase()}.`,
                { incidentId: incKey }
            );
            emitVictimStage({
                sessionId,
                type: 'processing',
                stage: 'coordinator_reviewed',
                text: 'Coordinator approved response.',
                incidentId: incident._id,
            });
        }

        if (['dispatched', 'resolved', 'closed'].includes(incident.status)) {
            return;
        }

        // Guard against duplicate active assignment for the same single-rescuer incident
        const existingActive = await Assignment.findOne({
            incidentId: incident._id,
            status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
        })
            .select('_id volunteerId')
            .lean();
        if (existingActive) {
            return;
        }

        // 2. Match & assign one primary simulated volunteer
        if (!(await waitSimulationMs(epoch, simState.stageTimings.volunteerAssignMs))) return;
        const candidates = await pickSimulatedVolunteers({ incident, orgId });
        if (candidates.length === 0) {
            pushEvent('no_volunteer', 'No simulated volunteers available for dispatch.', {
                incidentId: incKey,
            });
            return;
        }

        let selectedVol = null;
        let assignment = null;
        for (const candidate of candidates) {
            try {
                assignment = await createAssignment({
                    incidentId: incident._id.toString(),
                    volunteerId: candidate._id.toString(),
                    coordinatorId: coordinator._id,
                    orgId,
                    actorRole: coordinator.role,
                    requestContext: reqCtx,
                });
                selectedVol = candidate;
                break;
            } catch (assignErr) {
                if (assignErr?.statusCode === 400 || assignErr?.statusCode === 409) {
                    continue;
                }
                throw assignErr;
            }
        }

        if (!assignment || !selectedVol) {
            pushEvent('no_volunteer', 'No suitable simulated volunteer available for dispatch.', {
                incidentId: incKey,
            });
            return;
        }

        const destCoords = incident.location?.coordinates || [77.5015, 28.4744];
        await ensureRealisticDispatchLocation(selectedVol, destCoords, orgId);

        pushEvent(
            'volunteer_assigned',
            `Volunteer assigned: ${selectedVol.name} for incident #${incKey.slice(-6).toUpperCase()}.`,
            {
                incidentId: incKey,
                assignmentId: assignment._id.toString(),
                volunteerId: selectedVol._id.toString(),
            }
        );
        emitVictimStage({
            sessionId,
            type: 'volunteer_assigned',
            stage: 'volunteer_assigned',
            text: `Volunteer assigned: ${selectedVol.name}.`,
            incidentId: incident._id,
            assignmentId: assignment._id,
            volunteerName: selectedVol.name,
            incidentLocation: incidentLocObj,
            responderLocation: selectedVol.location?.coordinates
                ? {
                      longitude: selectedVol.location.coordinates[0],
                      latitude: selectedVol.location.coordinates[1],
                  }
                : null,
        });

        // Optional simulated reject-first-offer rule -> cleanly reject before reassigning
        if (simState.rejectFirstOffer && candidates.length > 1) {
            if (!(await waitSimulationMs(epoch, simState.stageTimings.volunteerAcceptMs * 0.5))) {
                return;
            }
            await respondToAssignment({
                assignmentId: assignment._id.toString(),
                userId: selectedVol.userId,
                action: 'reject',
                rejectionReason: '[SIMULATED] Responder unavailable; reassigning',
                requestContext: reqCtx,
            });
            pushEvent(
                'assignment_rejected',
                `${selectedVol.name} rejected offer (simulated rule); reassigning.`,
                { assignmentId: assignment._id.toString(), incidentId: incKey }
            );

            selectedVol = candidates[1];
            assignment = await createAssignment({
                incidentId: incident._id.toString(),
                volunteerId: selectedVol._id.toString(),
                coordinatorId: coordinator._id,
                orgId,
                actorRole: coordinator.role,
                requestContext: reqCtx,
            });
            await ensureRealisticDispatchLocation(selectedVol, destCoords, orgId);
            pushEvent(
                'volunteer_assigned',
                `Volunteer assigned: ${selectedVol.name} for incident #${incKey.slice(-6).toUpperCase()}.`,
                {
                    incidentId: incKey,
                    assignmentId: assignment._id.toString(),
                    volunteerId: selectedVol._id.toString(),
                }
            );
            emitVictimStage({
                sessionId,
                type: 'volunteer_assigned',
                stage: 'volunteer_assigned',
                text: `Volunteer assigned: ${selectedVol.name}.`,
                incidentId: incident._id,
                assignmentId: assignment._id,
                volunteerName: selectedVol.name,
                responderLocation: selectedVol.location?.coordinates
                    ? {
                          longitude: selectedVol.location.coordinates[0],
                          latitude: selectedVol.location.coordinates[1],
                      }
                    : null,
            });
        }

        // 3. Same assigned volunteer accepts assignment
        if (!(await waitSimulationMs(epoch, simState.stageTimings.volunteerAcceptMs))) return;
        await respondToAssignment({
            assignmentId: assignment._id.toString(),
            userId: selectedVol.userId,
            action: 'accept',
            requestContext: reqCtx,
        });
        pushEvent(
            'assignment_accepted',
            `Volunteer accepted assignment: ${selectedVol.name}.`,
            {
                incidentId: incKey,
                assignmentId: assignment._id.toString(),
                volunteerId: selectedVol._id.toString(),
            }
        );
        emitVictimStage({
            sessionId,
            type: 'volunteer_assigned',
            stage: 'assignment_accepted',
            text: `Volunteer accepted assignment (${selectedVol.name}).`,
            incidentId: incident._id,
            assignmentId: assignment._id,
            volunteerName: selectedVol.name,
        });

        // 4. Start rescue & stream simulated en-route GPS updates
        await startAssignment({
            assignmentId: assignment._id.toString(),
            userId: selectedVol.userId,
            requestContext: reqCtx,
        });
        pushEvent('volunteer_en_route', `Volunteer en route (Simulated): ${selectedVol.name}.`, {
            incidentId: incKey,
            assignmentId: assignment._id.toString(),
        });

        const startCoords = await ensureRealisticDispatchLocation(selectedVol, destCoords, orgId);

        const roadWaypoints = await fetchSimulatedRoadWaypoints(startCoords, destCoords, 12);
        const stepMs = simState.stageTimings.enRouteTotalMs / roadWaypoints.length;

        for (let i = 0; i < roadWaypoints.length; i += 1) {
            if (!(await waitSimulationMs(epoch, stepMs))) return;
            const [lon, lat] = roadWaypoints[i];
            const remainingFrac = 1 - (i + 1) / roadWaypoints.length;
            const simEtaMin = Math.max(1, Math.ceil(remainingFrac * 5));
            const emitText = i === 0 || i === 4 || i === 8 || i === roadWaypoints.length - 1;

            await Volunteer.updateOne(
                { _id: selectedVol._id },
                {
                    $set: {
                        location: { type: 'Point', coordinates: [lon, lat] },
                        locationUpdatedAt: new Date(),
                    },
                }
            );

            emitToOrgRoom({
                orgId,
                event: 'volunteer:location:updated',
                payload: {
                    volunteerId: selectedVol._id.toString(),
                    name: selectedVol.name,
                    availability: 'busy',
                    activeAssignmentId: assignment._id.toString(),
                    location: { type: 'Point', coordinates: [lon, lat] },
                    routeCoordinates: roadWaypoints,
                    locationUpdatedAt: new Date().toISOString(),
                    simulated: true,
                },
            });

            emitVictimStage({
                sessionId,
                type: 'volunteer_location',
                stage: 'volunteer_en_route',
                text: emitText
                    ? `Volunteer en route (Simulated): ${selectedVol.name} (Simulated ETA ~${simEtaMin} min).`
                    : null,
                incidentId: incident._id,
                assignmentId: assignment._id,
                volunteerName: selectedVol.name,
                incidentLocation: incidentLocObj,
                responderLocation: { longitude: lon, latitude: lat },
                etaMinutes: simEtaMin,
            });
        }

        // 5. Complete simulated rescue operation (separate from fulfillment submission)
        if (!(await waitSimulationMs(epoch, simState.stageTimings.rescueCompleteMs))) return;
        const rescued = Math.max(1, incident.trappedCount?.reported || 2);
        const primaryResource =
            incident.requiredResources?.[0]?.resource || 'medical_kit';

        await completeAssignment({
            assignmentId: assignment._id.toString(),
            userId: selectedVol.userId,
            verifiedRescuedCount: rescued,
            verifiedFulfilledResources: [
                { resource: primaryResource, quantity: 2, unit: 'units' },
            ],
            requestContext: reqCtx,
        });

        const baseSpecAfterRescue = getDemoVolunteerBaseSpec(selectedVol.phone);
        if (baseSpecAfterRescue?.location) {
            await Volunteer.updateOne(
                { _id: selectedVol._id },
                {
                    $set: {
                        location: {
                            type: 'Point',
                            coordinates: baseSpecAfterRescue.location,
                        },
                        locationText: baseSpecAfterRescue.locationText,
                        locationUpdatedAt: new Date(),
                    },
                }
            );
            emitToOrgRoom({
                orgId,
                event: 'volunteer:location:updated',
                payload: {
                    volunteerId: selectedVol._id.toString(),
                    name: selectedVol.name,
                    availability: 'available',
                    activeAssignmentId: null,
                    location: {
                        type: 'Point',
                        coordinates: baseSpecAfterRescue.location,
                    },
                    locationUpdatedAt: new Date().toISOString(),
                    simulated: true,
                },
            });
        }
        pushEvent(
            'rescue_completed',
            `Rescue operation completed (Simulated) by ${selectedVol.name}.`,
            {
                incidentId: incKey,
                assignmentId: assignment._id.toString(),
            }
        );
        emitVictimStage({
            sessionId,
            type: 'processing',
            stage: 'rescue_completed',
            text: 'Rescue operation completed (Simulated).',
            incidentId: incident._id,
            assignmentId: assignment._id,
            volunteerName: selectedVol.name,
            etaMinutes: 0,
        });

        // 6. Submit simulated fulfillments for remaining shortages -> awaiting coordinator verification
        const postCompleteInc = await Incident.findById(incident._id).lean();
        const shortagesToFulfill =
            Array.isArray(postCompleteInc?.resourceShortages) &&
            postCompleteInc.resourceShortages.length > 0
                ? postCompleteInc.resourceShortages.map((s) => ({
                      resource: s.resource,
                      quantity: Math.max(1, s.remainingQuantity || s.requiredQuantity || 1),
                      unit: s.unit || 'units',
                  }))
                : [{ resource: primaryResource, quantity: 2, unit: 'units' }];

        const createdFulfillments = [];
        for (const item of shortagesToFulfill) {
            const fulfillment = await createResourceFulfillment({
                incidentId: incident._id.toString(),
                user: {
                    _id: selectedVol.userId,
                    role: 'volunteer',
                    orgIds: [orgId],
                },
                payload: {
                    resourceType: item.resource,
                    quantity: item.quantity,
                    unit: item.unit,
                    assignmentId: assignment._id.toString(),
                    sourceType: 'volunteer',
                    notes: '[SIMULATED DEMO] Delivered simulated relief supplies',
                },
                requestContext: reqCtx,
            });
            createdFulfillments.push(fulfillment);
        }

        const primaryFulfillment = createdFulfillments[0];
        pushEvent(
            'awaiting_fulfillment_verification',
            `Awaiting fulfillment verification (${shortagesToFulfill.map((s) => `${s.resource} x${s.quantity}`).join(', ')}).`,
            {
                incidentId: incKey,
                fulfillmentId: primaryFulfillment?._id?.toString(),
            }
        );
        emitVictimStage({
            sessionId,
            type: 'processing',
            stage: 'awaiting_fulfillment_verification',
            text: 'Awaiting fulfillment verification.',
            incidentId: incident._id,
            assignmentId: assignment._id,
            volunteerName: selectedVol.name,
        });

        // 7. Coordinator verifies all simulated fulfillments & resolves incident
        if (!(await waitSimulationMs(epoch, simState.stageTimings.fulfillmentVerifyMs))) return;
        for (const ful of createdFulfillments) {
            await verifyResourceFulfillment({
                incidentId: incident._id.toString(),
                fulfillmentId: ful._id.toString(),
                user: coordinator,
                requestContext: reqCtx,
            });
        }

        await updateIncidentStatus({
            incidentId: incident._id.toString(),
            user: coordinator,
            payload: {
                status: 'resolved',
                reason: '[SIMULATED] Rescue operation completed and fulfillment verified by Demo Coordinator',
            },
            requestContext: reqCtx,
        });

        pushEvent(
            'fulfillment_verified',
            `Fulfillment verified by Demo Coordinator for incident #${incKey.slice(-6).toUpperCase()}.`,
            {
                incidentId: incKey,
                fulfillmentId: primaryFulfillment?._id?.toString(),
            }
        );
        emitVictimStage({
            sessionId,
            type: 'resolved',
            stage: 'fulfillment_verified',
            text: 'Fulfillment verified by Demo Coordinator.',
            incidentId: incident._id,
            assignmentId: assignment._id,
            volunteerName: selectedVol.name,
            etaMinutes: 0,
        });
    } catch (error) {
        pushEvent('simulation_error', `Simulation error: ${error.message}`);
        console.error('[Demo Simulation] Workflow error:', error.message);
    } finally {
        activeIncidentRuns.delete(incKey);
        simState.activeRuns = Math.max(0, simState.activeRuns - 1);
    }
};

export const handleDemoMessageProcessed = ({
    message,
    organization,
    triageResult,
}) => {
    if (!organization?.isDemo || !isDemoEnvironmentEnabled()) return;
    if (!message?.incidentId) return;

    pushEvent(
        'incident_created',
        `Incident created: #${message.incidentId.toString().slice(-6).toUpperCase()} (${triageResult?.outcome || 'NEW_INCIDENT'}).`,
        { incidentId: message.incidentId.toString() }
    );

    if (simState.status !== 'running') {
        return;
    }

    setImmediate(() => {
        runDemoIncidentWorkflow({
            incidentId: message.incidentId,
            sessionId: message.sessionId,
            orgId: organization._id,
            messageCreatedAt: message.createdAt || null,
        });
    });
};
