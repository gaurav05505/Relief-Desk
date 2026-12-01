import dotenv from 'dotenv';
import path from 'path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
const require = createRequire(import.meta.url);
const { io: ioClient } = require('../../../frontend/node_modules/socket.io-client/dist/socket.io.js');

const { default: app } = await import('../app.js');
const { default: Organization } = await import('../models/Organization.model.js');
const { default: User } = await import('../models/User.model.js');
const { default: Volunteer } = await import('../models/Volunteer.model.js');
const { default: Incident } = await import('../models/Incident.model.js');
const { default: Assignment } = await import('../models/Assignment.model.js');
const { default: Message } = await import('../models/Message.model.js');
const { default: ResourceFulfillment } = await import('../models/ResourceFulfillment.model.js');
const { default: AuditLog } = await import('../models/AuditLog.model.js');
const { default: emergencyQueue } = await import('../queues/emergency.queue.js');
const { default: notificationQueue } = await import('../queues/notification.queue.js');
const { default: redisConnection } = await import('../config/redis.config.js');
const { processEmergencyMessage } = await import('../services/emergency/processEmergencyMessage.emergency.js');
const { createNotificationWorker } = await import('../worker/notification.worker.js');
const { initSocketServer, closeSocketServer } = await import('../realtime/socket.js');
const { DEMO_ORG_SLUG } = await import('../services/demo/demoSeed.service.js');

const runTests = async () => {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/RD');

    const notifWorker = createNotificationWorker();

    const server = http.createServer(app);
    initSocketServer(server);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    const reqJson = async (urlPath, method, body, token) => {
        const headers = { 'content-type': 'application/json' };
        if (token) headers.authorization = `Bearer ${token}`;
        const res = await fetch(`${base}${urlPath}`, {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        return { status: res.status, data: await res.json() };
    };

    const pollFor = async (fn, timeoutMs = 15000) => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
            const val = await fn();
            if (val) return val;
            await new Promise((r) => setTimeout(r, 150));
        }
        return null;
    };

    const tag = Date.now();
    const realSlug = `real-isolation-org-${tag}`;
    const realEmail = `real_coord_${tag}@example.com`;
    let realOrgId = null;

    try {
        // 1. Create a real org to verify Demo Mode never touches real data
        const regReal = await reqJson('/api/auth/register', 'POST', {
            name: 'Real Coord',
            email: realEmail,
            password: 'RealPassword123!',
            organizationName: 'Real Org',
            organizationSlug: realSlug,
            region: 'Noida',
        });
        assert.equal(regReal.status, 201);
        realOrgId = regReal.data.organization.id;

        // 2. Enter Demo Coordinator session, reset any leftover demo state, start & configure fast delay
        const enterRes = await reqJson('/api/demo/enter-coordinator', 'POST', {});
        assert.equal(enterRes.status, 200);
        const demoToken = enterRes.data.token;
        const demoOrgId = enterRes.data.organization.id;
        assert.equal(enterRes.data.organization.slug, DEMO_ORG_SLUG);

        assert.equal((await reqJson('/api/demo/reset', 'POST', {}, demoToken)).status, 200);
        assert.equal((await reqJson('/api/demo/start', 'POST', {}, demoToken)).status, 200);

        const volCount = await Volunteer.countDocuments({ orgId: demoOrgId, isSimulated: true });
        assert.equal(volCount, 9, 'Expected 9 simulated demo volunteers');

        // Unauthenticated cannot access demo controls
        assert.equal((await reqJson('/api/demo/status', 'GET')).status, 401);

        // Configure fast test scaling (200ms base -> ~15x faster than 3000ms presentation pace)
        // First verify realistic default presentation timings exist on status
        const defaultStatus = await reqJson('/api/demo/status', 'GET', undefined, demoToken);
        assert.equal(defaultStatus.status, 200);
        assert.equal(defaultStatus.data.data.stageTimings.requestReceivedMs, 1000);
        assert.equal(defaultStatus.data.data.stageTimings.aiProcessingMs, 4000);
        assert.equal(defaultStatus.data.data.stageTimings.enRouteTotalMs, 18000);
        assert.equal(defaultStatus.data.data.stageTimings.rescueCompleteMs, 10000);
        assert.equal(defaultStatus.data.data.stageTimings.fulfillmentVerifyMs, 5000);

        const cfgRes = await reqJson(
            '/api/demo/config',
            'PATCH',
            { responseDelayMs: 200, rejectFirstOffer: false },
            demoToken
        );
        assert.equal(cfgRes.status, 200);
        assert.equal(cfgRes.data.data.responseDelayMs, 200);

        // 3. Real victim fetches Demo NGO context and submits emergency with GPS
        const orgCtx = await reqJson('/api/messages/org-context?demo=true', 'GET');
        assert.equal(orgCtx.status, 200);
        assert.equal(orgCtx.data.data.slug, DEMO_ORG_SLUG);
        assert.equal(orgCtx.data.data.isDemo, true);

        const msgRes = await reqJson('/api/messages', 'POST', {
            orgSlug: DEMO_ORG_SLUG,
            rawText: 'Need urgent flood rescue for 3 people at Knowledge Park III gate',
            location: { latitude: 28.4744, longitude: 77.5015 },
            locationText: 'Knowledge Park III Gate',
        });
        assert.equal(msgRes.status, 201);
        assert.ok(msgRes.data.data.sessionId);

        // Create a deterministic in-process message for the same Demo NGO so an external
        // worker sharing Redis Cloud cannot steal the BullMQ job mid-test
        const crypto = await import('node:crypto');
        const sessionId = crypto.randomBytes(32).toString('hex');
        const simMsg = await Message.create({
            orgId: demoOrgId,
            sessionId,
            rawText: 'Need urgent flood rescue for 3 people at Knowledge Park III gate',
            victimLocation: { type: 'Point', coordinates: [77.5015, 28.4744] },
            locationText: 'Knowledge Park III Gate',
            language: 'en',
            status: 'pending',
        });

        // Connect victim session socket (read-only) to collect live stage updates
        const victimEvents = [];
        const victimSock = ioClient(`http://127.0.0.1:${port}`, {
            auth: { sessionId },
            transports: ['websocket'],
            reconnection: false,
            forceNew: true,
        });
        await new Promise((resolve) => victimSock.once('connect', resolve));
        victimSock.on('victim:status', (evt) => victimEvents.push(evt));

        await processEmergencyMessage(simMsg._id.toString(), {
            extractEmergencyInfo: async (text) => ({
                situation: text,
                category: 'flood',
                number_of_people: 3,
                trapped: 3,
                injuries: 0,
                urgency: 'critical',
                urgent_needs: ['water_rescue', 'boat', 'medical_kit'],
                location: {
                    mentioned: 'Knowledge Park III, Greater Noida',
                    is_specific: true,
                    location_confidence: 'high',
                },
                additional_info: null,
                summary: 'Flood emergency near Knowledge Park III',
                confidence: 0.94,
            }),
            requestContext: { source: 'worker', requestId: `demo-job-${simMsg._id}` },
        });

        // Wait for full simulated rescue lifecycle to complete
        let lastSnap = null;
        const completed = await pollFor(async () => {
            const snap = await reqJson(`/api/messages/session/${sessionId}/status`, 'GET');
            if (snap.status !== 200) return null;
            lastSnap = snap.data.data;
            const d = snap.data.data;
            if (
                d.assignment?.status === 'completed' &&
                d.fulfillment?.status === 'verified' &&
                d.incident?.status === 'resolved'
            ) {
                return d;
            }
            return null;
        }, 25000);

        if (!completed) {
            const demoDiag = await reqJson('/api/demo/status', 'GET', undefined, demoToken);
            console.error('DIAG lastSnap:', JSON.stringify(lastSnap));
            console.error('DIAG demoStatus:', JSON.stringify(demoDiag.data?.data));
        }

        assert.ok(completed, 'Expected full simulated rescue & verified fulfillment');
        assert.equal(completed.assignment.isSimulated, true);
        assert.equal(completed.fulfillment.status, 'verified');
        assert.equal(completed.incident.status, 'resolved');

        // Verify Coordinator GET /api/incidents retrieves the persisted Demo NGO incident with GeoJSON coords
        const coordIncRes = await reqJson('/api/incidents?limit=20', 'GET', undefined, demoToken);
        assert.equal(coordIncRes.status, 200);
        const foundInc = coordIncRes.data.data.find((i) => i._id === String(completed.incident.id));
        assert.ok(foundInc, 'Demo Coordinator must retrieve the demo incident');
        assert.equal(foundInc.status, 'resolved');
        assert.equal(foundInc.location?.type, 'Point');
        assert.equal(foundInc.location?.coordinates?.length, 2);

        // Verify exactly ONE assignment was created for the emergency & same volunteer accepted
        const allAsgs = await Assignment.find({ incidentId: completed.incident.id }).lean();
        assert.equal(allAsgs.length, 1, 'Expected exactly 1 primary volunteer assignment');
        assert.equal(allAsgs[0].status, 'completed');

        // Verify victim socket received exact standardized stages + moving responder coordinates
        const verifiedEvt = await pollFor(
            async () => victimEvents.find((e) => e.stage === 'fulfillment_verified') || null,
            3000
        );
        const stages = victimEvents.map((e) => e.stage);
        assert.ok(stages.includes('incident_created'));
        assert.ok(stages.includes('coordinator_reviewed'));
        assert.ok(stages.includes('volunteer_assigned'));
        assert.ok(stages.includes('assignment_accepted'));
        assert.ok(stages.includes('volunteer_en_route'));
        assert.ok(stages.includes('rescue_completed'));
        assert.ok(stages.includes('awaiting_fulfillment_verification'));
        assert.ok(verifiedEvt, 'Expected fulfillment_verified event on victim socket');
        assert.ok(
            victimEvents.some((e) => e.text === 'Rescue operation completed (Simulated).'),
            'Expected standardized rescue completion wording'
        );
        const movedPoints = new Set(
            victimEvents
                .filter((e) => e.responderLocation)
                .map((e) => `${e.responderLocation.longitude},${e.responderLocation.latitude}`)
        );
        assert.ok(movedPoints.size >= 3, 'Expected moving simulated responder marker coordinates');

        const assignedEvt = victimEvents.find(
            (e) => e.stage === 'volunteer_assigned' && e.responderLocation && e.incidentLocation
        );
        assert.ok(assignedEvt, 'Expected initial volunteer_assigned event with both locations');
        const distMeters = (a, b) => {
            const toRad = (deg) => (deg * Math.PI) / 180;
            const dLat = toRad(b.latitude - a.latitude);
            const dLon = toRad(b.longitude - a.longitude);
            const h =
                Math.sin(dLat / 2) ** 2 +
                Math.cos(toRad(a.latitude)) *
                    Math.cos(toRad(b.latitude)) *
                    Math.sin(dLon / 2) ** 2;
            return 2 * 6371000 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
        };
        const initialGapM = distMeters(assignedEvt.responderLocation, assignedEvt.incidentLocation);
        assert.ok(
            initialGapM >= 300,
            `Expected initial responder gap >= 300m, got ${initialGapM.toFixed(1)}m`
        );
        const enRouteEvts = victimEvents.filter(
            (e) => e.stage === 'volunteer_en_route' && e.responderLocation && e.incidentLocation
        );
        assert.ok(enRouteEvts.length >= 2, 'Expected multiple en-route responder location updates');
        const finalGapM = distMeters(
            enRouteEvts[enRouteEvts.length - 1].responderLocation,
            enRouteEvts[enRouteEvts.length - 1].incidentLocation
        );
        assert.ok(
            finalGapM < initialGapM,
            `Expected responder to move closer (initial ${initialGapM.toFixed(1)}m -> final ${finalGapM.toFixed(1)}m)`
        );

        // Verify Victim AI chat endpoint responds with calm human-readable guidance
        const chatRes = await reqJson(
            `/api/messages/session/${sessionId}/chat`,
            'POST',
            { message: 'Who is coming to help me and what should I do while waiting?' }
        );
        assert.equal(chatRes.status, 200, 'Expected Victim AI chat endpoint to succeed');
        assert.ok(
            typeof chatRes.data?.data?.reply === 'string' &&
                chatRes.data.data.reply.trim().length > 10,
            'Expected non-empty Victim AI chat reply'
        );

        // Verify audit history via Coordinator API
        const auditApiRes = await reqJson('/api/audit-logs?limit=20', 'GET', undefined, demoToken);
        assert.equal(auditApiRes.status, 200);
        assert.ok(auditApiRes.data.data.length >= 4, 'Expected audit logs across simulation lifecycle');

        // Submit a second emergency on a different session & verify zero cross-incident event contamination
        const session2Id = crypto.randomBytes(32).toString('hex');
        const victim2Events = [];
        const victim2Sock = ioClient(`http://127.0.0.1:${port}`, {
            auth: { sessionId: session2Id },
            transports: ['websocket'],
            reconnection: false,
            forceNew: true,
        });
        await new Promise((resolve) => victim2Sock.once('connect', resolve));
        victim2Sock.on('victim:status', (evt) => victim2Events.push(evt));

        const simMsg2 = await Message.create({
            orgId: demoOrgId,
            sessionId: session2Id,
            rawText: 'Fire reported at Alpha I Sector, 2 injured',
            victimLocation: { type: 'Point', coordinates: [77.515, 28.485] },
            locationText: 'Alpha I Sector',
            language: 'en',
            status: 'pending',
        });

        await processEmergencyMessage(simMsg2._id.toString(), {
            extractEmergencyInfo: async (text) => ({
                situation: text,
                category: 'fire',
                number_of_people: 2,
                trapped: 0,
                injuries: 2,
                urgency: 'high',
                urgent_needs: ['fire_extinguisher', 'medical_kit'],
                location: {
                    mentioned: 'Alpha I Sector, Greater Noida',
                    is_specific: true,
                    location_confidence: 'high',
                },
                additional_info: null,
                summary: 'Fire emergency at Alpha I Sector',
                confidence: 0.91,
            }),
            requestContext: { source: 'worker', requestId: `demo-job-${simMsg2._id}` },
        });

        const completed2 = await pollFor(async () => {
            const snap = await reqJson(`/api/messages/session/${session2Id}/status`, 'GET');
            if (snap.status !== 200) return null;
            const d = snap.data.data;
            if (
                d.assignment?.status === 'completed' &&
                d.fulfillment?.status === 'verified' &&
                d.incident?.status === 'resolved'
            ) {
                return d;
            }
            return null;
        }, 25000);
        assert.ok(completed2, 'Expected second simulated incident to complete');
        assert.notEqual(String(completed2.incident.id), String(completed.incident.id));

        // Ensure victim1 socket never received events from incident 2 and vice versa
        assert.equal(
            victimEvents.some((e) => e.incidentId === String(completed2.incident.id)),
            false,
            'Victim 1 must NOT receive incident 2 events'
        );
        assert.equal(
            victim2Events.some((e) => e.incidentId === String(completed.incident.id)),
            false,
            'Victim 2 must NOT receive incident 1 events'
        );

        victimSock.disconnect();
        victim2Sock.disconnect();
        console.log('PASS 1: Complete 14-point Victim -> AI -> Demo Coordinator -> Volunteer -> Fulfillment -> Audit & Isolation workflow');

        // 4. Pause / Resume / Reset & Real Org isolation check
        assert.equal((await reqJson('/api/demo/pause', 'POST', {}, demoToken)).data.data.status, 'paused');
        assert.equal((await reqJson('/api/demo/resume', 'POST', {}, demoToken)).data.data.status, 'running');

        const resetRes = await reqJson('/api/demo/reset', 'POST', {}, demoToken);
        assert.equal(resetRes.status, 200);
        assert.equal(await Incident.countDocuments({ orgId: demoOrgId }), 0);
        assert.equal(await Assignment.countDocuments({ orgId: demoOrgId }), 0);

        // Real org still exists untouched
        const realOrgExists = await Organization.findById(realOrgId).lean();
        assert.ok(realOrgExists, 'Real organization must remain untouched after demo reset');

        // 5. Production safety guard strictly disables demo endpoints even if ENABLE_DEMO_SIMULATION=true
        const prevNodeEnv = process.env.NODE_ENV;
        const prevEnable = process.env.ENABLE_DEMO_SIMULATION;
        process.env.NODE_ENV = 'production';
        process.env.ENABLE_DEMO_SIMULATION = 'true';
        const prodBlocked = await reqJson('/api/demo/status', 'GET', undefined, demoToken);
        assert.equal(prodBlocked.status, 403);
        process.env.NODE_ENV = prevNodeEnv;
        if (prevEnable !== undefined) process.env.ENABLE_DEMO_SIMULATION = prevEnable;
        else delete process.env.ENABLE_DEMO_SIMULATION;

        console.log('PASS 2: Pause/Resume/Reset, Real Org isolation & Production safety guard');
        console.log('\nALL LIVE DEMO SIMULATION TESTS PASSED');
    } finally {
        await closeSocketServer();
        server.close();
        await notifWorker.close();
        if (realOrgId) {
            await Organization.deleteOne({ _id: realOrgId });
            await User.deleteMany({ email: realEmail });
        }
        await notificationQueue.close();
        await emergencyQueue.close();
        if (redisConnection.status !== 'end') await redisConnection.quit();
        await mongoose.disconnect();
    }
};

runTests().catch((err) => {
    console.error('DEMO SIMULATION TEST FAILED:', err);
    process.exit(1);
});
