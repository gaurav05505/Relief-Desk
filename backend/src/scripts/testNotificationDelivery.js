import dotenv from 'dotenv';
import path from 'path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const { default: app } = await import('../app.js');
const { default: Organization } = await import('../models/Organization.model.js');
const { default: User } = await import('../models/User.model.js');
const { default: Volunteer } = await import('../models/Volunteer.model.js');
const { default: VolunteerInvite } = await import('../models/VolunteerInvite.model.js');
const { default: Incident } = await import('../models/Incident.model.js');
const { default: Message } = await import('../models/Message.model.js');
const { default: Assignment } = await import('../models/Assignment.model.js');
const { default: Notification } = await import('../models/Notification.model.js');
const { default: genToken } = await import('../utils/generateToken.util.js');
const { Queue } = await import('bullmq');
const { default: notificationQueue } = await import('../queues/notification.queue.js');
const { default: emergencyQueue } = await import('../queues/emergency.queue.js');
const { default: redisConnection } = await import('../config/redis.config.js');
const { createNotificationWorker } = await import('../worker/notification.worker.js');
const {
    initSocketServer,
    closeSocketServer,
} = await import('../realtime/socket.js');
const {
    createNotification,
    createBulkNotifications,
    deliverPersistedNotification,
} = await import('../services/notification/notification.service.js');
const { processEmergencyMessage } = await import(
    '../services/emergency/processEmergencyMessage.emergency.js'
);

const connectSocketIO = (port, token = null) =>
    new Promise((resolve, reject) => {
        const ws = new WebSocket(
            `ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`
        );
        const events = [];
        let settled = false;

        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                ws.close();
                reject(new Error('Socket.IO handshake timeout'));
            }
        }, 5000);

        ws.addEventListener('message', (evt) => {
            const data = String(evt.data);

            if (data === '2') {
                ws.send('3');
                return;
            }

            if (data.startsWith('0')) {
                const authPayload = token ? JSON.stringify({ token }) : '';
                ws.send(`40${authPayload}`);
                return;
            }

            if (data.startsWith('40')) {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    resolve({ ws, events });
                }
                return;
            }

            if (data.startsWith('44')) {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    const errBody = data.slice(2);
                    ws.close();
                    reject(new Error(`Socket auth rejected: ${errBody}`));
                }
                return;
            }

            if (data.startsWith('42')) {
                try {
                    const [eventName, payload] = JSON.parse(data.slice(2));
                    events.push({ eventName, payload });
                } catch {
                    // ignore malformed test packet
                }
            }
        });

        ws.addEventListener('error', () => {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                reject(new Error('WebSocket connection error'));
            }
        });
    });

const waitForEvent = async (events, predicate, timeoutMs = 10000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const match = events.find(predicate);
        if (match) return match;
        await new Promise((r) => setTimeout(r, 50));
    }
    return null;
};

const runTests = async () => {
    await mongoose.connect(
        process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/RD'
    );
    await Promise.all([
        Notification.syncIndexes(),
        Incident.syncIndexes(),
        Assignment.syncIndexes(),
        Volunteer.syncIndexes(),
        Message.syncIndexes(),
    ]);

    const httpServer = http.createServer(app);
    initSocketServer(httpServer);
    await new Promise((r) => httpServer.listen(0, '127.0.0.1', r));
    const { port } = httpServer.address();
    const base = `http://127.0.0.1:${port}`;

    const tag = Date.now();
    const testQueueName = `notif-delivery-test-${tag}`;
    const testNotifQueue = new Queue(testQueueName, {
        connection: redisConnection,
        defaultJobOptions: {
            attempts: 3,
            backoff: { type: 'exponential', delay: 500 },
            removeOnComplete: true,
            removeOnFail: true,
        },
    });
    const worker = createNotificationWorker(undefined, {
        queueName: testQueueName,
    });
    const pw = 'Password123!';
    const coordA1Email = `notif_ca1_${tag}@example.com`;
    const coordA2Email = `notif_ca2_${tag}@example.com`;
    const coordBEmail = `notif_cb_${tag}@example.com`;
    const vol1Email = `notif_v1_${tag}@example.com`;
    const orgSlugA = `notif-org-a-${tag}`;
    const orgSlugB = `notif-org-b-${tag}`;
    const phone1 = `+9151${String(tag).slice(-8)}`;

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

    let orgAId;
    let orgBId;
    const openSockets = [];

    try {
        // Setup Org A (2 coordinators + 1 volunteer) and Org B (1 coordinator)
        const regA = await reqJson('/api/auth/register', 'POST', {
            name: 'Coord A1',
            email: coordA1Email,
            password: pw,
            organizationName: 'Notif Org A',
            organizationSlug: orgSlugA,
            region: 'Noida',
        });
        const tokenCoordA1 = regA.data.token;
        const coordA1Id = regA.data.user.id;
        orgAId = regA.data.organization.id;

        const coordA2 = await User.create({
            name: 'Coord A2',
            email: coordA2Email,
            passwordHash: await bcrypt.hash(pw, 10),
            role: 'coordinator',
            orgIds: [orgAId],
        });
        const tokenCoordA2 = genToken(coordA2);
        const coordA2Id = coordA2._id.toString();

        const regB = await reqJson('/api/auth/register', 'POST', {
            name: 'Coord B',
            email: coordBEmail,
            password: pw,
            organizationName: 'Notif Org B',
            organizationSlug: orgSlugB,
            region: 'Mumbai',
        });
        const tokenCoordB = regB.data.token;
        const coordBId = regB.data.user.id;
        orgBId = regB.data.organization.id;

        const invA = await reqJson(
            '/api/volunteers/invitations',
            'POST',
            { orgId: orgAId, maxUses: 5 },
            tokenCoordA1
        );
        const regV1 = await reqJson('/api/volunteers/register', 'POST', {
            name: 'Notif Vol 1',
            email: vol1Email,
            password: pw,
            phone: phone1,
            inviteToken: invA.data.data.inviteToken,
            equipment: ['boat'],
            location: { longitude: 77.364, latitude: 28.621 },
        });
        const tokenVol1 = regV1.data.token;
        const vol1UserId = regV1.data.user.id;
        const vol1Id = regV1.data.volunteer.id;

        await Volunteer.updateOne(
            { _id: vol1Id },
            {
                $set: {
                    availability: 'available',
                    skills: ['water_rescue'],
                    verifiedCapacity: { rescue: 4, boat: 1 },
                    capacityVerifiedAt: new Date(),
                },
            }
        );

        // --- 1 & 2. Direct notification creation, metadata sanitization, idempotency, cross-org check ---
        // Cross-org recipient rejected
        await assert.rejects(
            () =>
                createNotification({
                    orgId: orgAId,
                    recipientId: coordBId,
                    type: 'SYSTEM_ALERT',
                    title: 'Cross org test',
                    message: 'Should fail',
                    entityType: 'System',
                    enqueueDelivery: false,
                }),
            (err) => err.statusCode === 403
        );

        const c1 = await createNotification({
            orgId: orgAId,
            recipientId: coordA1Id,
            type: 'SYSTEM_ALERT',
            title: 'System check',
            message: 'Initial system notification',
            entityType: 'System',
            priority: 'high',
            metadata: {
                safeField: 'ok',
                password: 'secret-password',
                token: 'secret-jwt',
                rawText: 'Sensitive victim message',
            },
            idempotencyKey: `test-idem-${tag}`,
            enqueueDelivery: false,
        });
        assert.equal(c1.created, true);
        assert.equal(c1.notification.metadata.safeField, 'ok');
        assert.equal(c1.notification.metadata.password, undefined);
        assert.equal(c1.notification.metadata.token, undefined);
        assert.equal(c1.notification.metadata.rawText, undefined);

        // Idempotent duplicate returns existing
        const c1Dup = await createNotification({
            orgId: orgAId,
            recipientId: coordA1Id,
            type: 'SYSTEM_ALERT',
            title: 'System check',
            message: 'Initial system notification',
            entityType: 'System',
            idempotencyKey: `test-idem-${tag}`,
            enqueueDelivery: false,
        });
        assert.equal(c1Dup.created, false);
        assert.equal(c1Dup.duplicate, true);
        assert.equal(c1Dup.notification._id.toString(), c1.notification._id.toString());

        // Bulk notification creation + idempotency prefix
        const bulk1 = await createBulkNotifications({
            orgId: orgAId,
            recipientIds: [coordA1Id, coordA2Id],
            type: 'INCIDENT_CREATED',
            title: 'Bulk test',
            message: 'Bulk alert message',
            entityType: 'Organization',
            entityId: orgAId,
            priority: 'low',
            idempotencyKeyPrefix: `bulk-${tag}`,
            enqueueDelivery: false,
        });
        assert.equal(bulk1.createdCount, 2);

        const bulk1Retry = await createBulkNotifications({
            orgId: orgAId,
            recipientIds: [coordA1Id, coordA2Id],
            type: 'INCIDENT_CREATED',
            title: 'Bulk test',
            message: 'Bulk alert message',
            entityType: 'Organization',
            entityId: orgAId,
            idempotencyKeyPrefix: `bulk-${tag}`,
            enqueueDelivery: false,
        });
        assert.equal(bulk1Retry.createdCount, 0);
        assert.equal(bulk1Retry.duplicateCount, 2);
        console.log('PASS 1, 2 & 19: Creation, bulk creation, metadata sanitization & idempotency');

        // --- 3-11. Notification APIs, pagination, filters, ownership, validation ---
        assert.equal((await reqJson('/api/notifications', 'GET')).status, 401);
        assert.equal(
            (await reqJson('/api/notifications?unreadOnly=bogus', 'GET', undefined, tokenCoordA1)).status,
            400
        );
        assert.equal(
            (await reqJson(`/api/notifications?recipientId=${coordA2Id}`, 'GET', undefined, tokenCoordA1)).status,
            400
        );
        assert.equal(
            (await reqJson('/api/notifications/not-valid-id', 'GET', undefined, tokenCoordA1)).status,
            400
        );

        const listPage1 = await reqJson(
            '/api/notifications?page=1&limit=1&unreadOnly=true&sortOrder=asc',
            'GET',
            undefined,
            tokenCoordA1
        );
        assert.equal(listPage1.status, 200);
        assert.equal(listPage1.data.data.length, 1);
        assert.equal(listPage1.data.pagination.total, 2);
        assert.equal(listPage1.data.pagination.totalPages, 2);

        const filteredPriority = await reqJson(
            '/api/notifications?priority=high&type=SYSTEM_ALERT',
            'GET',
            undefined,
            tokenCoordA1
        );
        assert.equal(filteredPriority.status, 200);
        assert.equal(filteredPriority.data.data.length, 1);
        assert.equal(filteredPriority.data.data[0]._id, c1.notification._id.toString());

        const unreadBefore = await reqJson(
            '/api/notifications/unread-count',
            'GET',
            undefined,
            tokenCoordA1
        );
        assert.equal(unreadBefore.status, 200);
        assert.equal(unreadBefore.data.data.unreadCount, 2);

        // Ownership & cross-org checks
        assert.equal(
            (await reqJson(`/api/notifications/${c1.notification._id}`, 'GET', undefined, tokenCoordA2)).status,
            403
        );
        assert.equal(
            (await reqJson(`/api/notifications/${c1.notification._id}`, 'GET', undefined, tokenCoordB)).status,
            403
        );
        assert.equal(
            (await reqJson(`/api/notifications/${c1.notification._id}/read`, 'PATCH', {}, tokenCoordA2)).status,
            403
        );

        // Single notification retrieval & mark as read
        const singleRes = await reqJson(
            `/api/notifications/${c1.notification._id}`,
            'GET',
            undefined,
            tokenCoordA1
        );
        assert.equal(singleRes.status, 200);

        const markOneRes = await reqJson(
            `/api/notifications/${c1.notification._id}/read`,
            'PATCH',
            {},
            tokenCoordA1
        );
        assert.equal(markOneRes.status, 200);
        assert.equal(markOneRes.data.data.isRead, true);
        assert.ok(markOneRes.data.data.readAt);
        assert.equal(markOneRes.data.unreadCount, 1);

        // Mark all as read (only affects Coord A1, NOT Coord A2!)
        const markAllRes = await reqJson(
            '/api/notifications/read-all',
            'PATCH',
            {},
            tokenCoordA1
        );
        assert.equal(markAllRes.status, 200);
        assert.equal(markAllRes.data.data.modifiedCount, 1);
        assert.equal(markAllRes.data.data.unreadCount, 0);

        const unreadA2 = await reqJson(
            '/api/notifications/unread-count',
            'GET',
            undefined,
            tokenCoordA2
        );
        assert.equal(unreadA2.data.data.unreadCount, 1);
        console.log('PASS 3-11: Retrieval, pagination, filters, read/read-all, ownership & validation');

        // --- 12-17. Socket.IO auth, unauthorized rejection, multi-connection private rooms, BullMQ delivery ---
        await assert.rejects(() => connectSocketIO(port, null), /Authentication required/i);
        await assert.rejects(() => connectSocketIO(port, 'invalid.jwt.token'), /Invalid token/i);

        // Connect 2 simultaneous sockets for Coord A1 and 1 socket for Coord B
        const sockA1First = await connectSocketIO(port, tokenCoordA1);
        const sockA1Second = await connectSocketIO(port, tokenCoordA1);
        const sockB = await connectSocketIO(port, tokenCoordB);
        openSockets.push(sockA1First.ws, sockA1Second.ws, sockB.ws);

        // Verify initial unread-count sync on connect
        const initCountEvt = await waitForEvent(
            sockA1First.events,
            (e) => e.eventName === 'notification:unread-count'
        );
        assert.ok(initCountEvt);

        // Enqueued notification for Coord A1 delivers via BullMQ worker to BOTH Coord A1 sockets, NOT Coord B
        const realtimeNotif = await createNotification(
            {
                orgId: orgAId,
                recipientId: coordA1Id,
                type: 'SYSTEM_ALERT',
                title: 'Real-time alert',
                message: 'Delivered via BullMQ and Socket.IO',
                entityType: 'System',
                priority: 'critical',
                enqueueDelivery: true,
            },
            { queue: testNotifQueue }
        );

        const evt1 = await waitForEvent(
            sockA1First.events,
            (e) =>
                e.eventName === 'notification:new' &&
                e.payload?._id === realtimeNotif.notification._id.toString()
        );
        const evt2 = await waitForEvent(
            sockA1Second.events,
            (e) =>
                e.eventName === 'notification:new' &&
                e.payload?._id === realtimeNotif.notification._id.toString()
        );
        assert.ok(evt1, 'First socket for Coord A1 did not receive notification:new');
        assert.ok(evt2, 'Second socket for Coord A1 did not receive notification:new');

        // Confirm Coord B did NOT receive Coord A1's private notification
        await new Promise((r) => setTimeout(r, 200));
        const leakedToB = sockB.events.find(
            (e) =>
                e.eventName === 'notification:new' &&
                e.payload?._id === realtimeNotif.notification._id.toString()
        );
        assert.equal(leakedToB, undefined);

        // Confirm DB distinguishes emission/delivery from user read state
        const deliveredDoc = await Notification.findById(
            realtimeNotif.notification._id
        ).lean();
        assert.equal(deliveredDoc.deliveryStatus, 'delivered');
        assert.ok(deliveredDoc.emittedAt);
        assert.ok(deliveredDoc.deliveredAt);
        assert.equal(deliveredDoc.isRead, false);
        assert.equal(deliveredDoc.readAt, null);

        // Idempotent worker re-delivery does not duplicate emission
        const redeliverRes = await deliverPersistedNotification(
            realtimeNotif.notification._id.toString()
        );
        assert.equal(redeliverRes.status, 'already_delivered');
        console.log('PASS 12-14 & 17: Socket.IO JWT auth, private multi-socket delivery & BullMQ worker');

        // --- 15 & 16. Offline persistence + reconnection retrieval ---
        // Coord A2 has NO active socket connection -> BullMQ worker marks offline_persisted (pending)
        const offlineNotif = await createNotification(
            {
                orgId: orgAId,
                recipientId: coordA2Id,
                type: 'SYSTEM_ALERT',
                title: 'Offline test alert',
                message: 'Queued while Coord A2 is offline',
                entityType: 'System',
                enqueueDelivery: true,
            },
            { queue: testNotifQueue }
        );
        let offlineDoc;
        for (let i = 0; i < 40; i++) {
            offlineDoc = await Notification.findById(
                offlineNotif.notification._id
            ).lean();
            if (offlineDoc?.deliveryAttempts >= 1) break;
            await new Promise((r) => setTimeout(r, 100));
        }
        assert.equal(offlineDoc.deliveryStatus, 'pending');
        assert.equal(offlineDoc.emittedAt, null);
        assert.equal(offlineDoc.isRead, false);

        // Coord A2 connects later -> receives unread-count on reconnect & fetches missed notification via REST
        const sockA2Reconnect = await connectSocketIO(port, tokenCoordA2);
        openSockets.push(sockA2Reconnect.ws);
        const a2UnreadEvt = await waitForEvent(
            sockA2Reconnect.events,
            (e) => e.eventName === 'notification:unread-count'
        );
        assert.ok(a2UnreadEvt);
        assert.ok(a2UnreadEvt.payload.unreadCount >= 2);

        const a2MissedList = await reqJson(
            '/api/notifications?unreadOnly=true',
            'GET',
            undefined,
            tokenCoordA2
        );
        assert.ok(
            a2MissedList.data.data.some(
                (n) => n._id === offlineNotif.notification._id.toString()
            )
        );
        console.log('PASS 15 & 16: Offline persistence & reconnection retrieval');

        // --- 18. Retry / failure tracking behavior ---
        const failNotif = await createNotification({
            orgId: orgAId,
            recipientId: coordA1Id,
            type: 'SYSTEM_ALERT',
            title: 'Failure tracking test',
            message: 'Simulate emitter failure',
            entityType: 'System',
            enqueueDelivery: false,
        });
        await assert.rejects(
            () =>
                deliverPersistedNotification(failNotif.notification._id.toString(), {
                    attemptNumber: 1,
                    maxAttempts: 3,
                    emitter: async () => {
                        throw new Error('Transient socket error');
                    },
                }),
            /Transient socket error/
        );
        const afterAttempt1 = await Notification.findById(
            failNotif.notification._id
        ).lean();
        assert.equal(afterAttempt1.deliveryStatus, 'pending');
        assert.equal(afterAttempt1.deliveryAttempts, 1);

        await assert.rejects(
            () =>
                deliverPersistedNotification(failNotif.notification._id.toString(), {
                    attemptNumber: 3,
                    maxAttempts: 3,
                    emitter: async () => {
                        throw new Error('Socket error Bearer secret_abc');
                    },
                }),
            /Socket error/
        );
        const afterFinalAttempt = await Notification.findById(
            failNotif.notification._id
        ).lean();
        assert.equal(afterFinalAttempt.deliveryStatus, 'failed');
        assert.equal(afterFinalAttempt.deliveryAttempts, 2);
        assert.ok(!afterFinalAttempt.failureReason.includes('secret_abc'));
        console.log('PASS 18: Retry backoff state & sanitized final failure tracking');

        // --- 20. Incident event integration ---
        const inc = await Incident.create({
            orgId: orgAId,
            type: 'flood',
            urgency: 'medium',
            summary: 'Integration flood incident',
            locationText: 'Sector 62, Noida',
            location: { type: 'Point', coordinates: [77.3643, 28.6211] },
            trappedCount: { reported: 4, verified: null },
            requiredEquipment: ['boat'],
            requiredSkills: ['water_rescue'],
            status: 'pending_review',
            reviewStatus: 'pending_review',
        });

        await reqJson(
            `/api/incidents/${inc._id}/review`,
            'PATCH',
            { reviewStatus: 'approved', reason: 'Verified' },
            tokenCoordA1
        );
        await reqJson(
            `/api/incidents/${inc._id}`,
            'PATCH',
            { urgency: 'critical' },
            tokenCoordA1
        );

        const incNotifs = await Notification.find({
            orgId: orgAId,
            recipientId: coordA1Id,
            entityType: 'Incident',
            entityId: inc._id,
        }).lean();
        const incNotifTypes = incNotifs.map((n) => n.type);
        assert.ok(incNotifTypes.includes('INCIDENT_APPROVED'));
        assert.ok(incNotifTypes.includes('INCIDENT_URGENCY_ESCALATED'));
        console.log('PASS 20: Incident management workflow integration');

        // --- 21. Assignment event integration ---
        // Connect volunteer socket too and wait until initial unread-count sync confirms room join
        const sockVol1 = await connectSocketIO(port, tokenVol1);
        openSockets.push(sockVol1.ws);
        await waitForEvent(
            sockVol1.events,
            (e) => e.eventName === 'notification:unread-count'
        );

        const asgRes = await reqJson(
            '/api/assignments',
            'POST',
            { incidentId: inc._id, volunteerId: vol1Id },
            tokenCoordA1
        );
        assert.equal(asgRes.status, 201);
        const asgId = asgRes.data.data._id;

        // Verify persisted ASSIGNMENT_OFFERED for volunteer and deliver over Socket.IO
        const offeredDoc = await Notification.findOne({
            orgId: orgAId,
            recipientId: vol1UserId,
            type: 'ASSIGNMENT_OFFERED',
            entityType: 'Assignment',
            entityId: asgId,
        }).lean();
        assert.ok(offeredDoc, 'Missing persisted ASSIGNMENT_OFFERED notification');

        // Re-enqueue onto isolated test queue if host server worker hasn't delivered to test socket
        await testNotifQueue.add('deliver-notification', {
            notificationId: offeredDoc._id.toString(),
        });

        // Volunteer receives real-time ASSIGNMENT_OFFERED notification
        const volOfferEvt = await waitForEvent(
            sockVol1.events,
            (e) =>
                e.eventName === 'notification:new' &&
                e.payload?.type === 'ASSIGNMENT_OFFERED' &&
                e.payload?.entityId === asgId
        );
        assert.ok(volOfferEvt, 'Volunteer did not receive ASSIGNMENT_OFFERED over Socket.IO');

        await reqJson(
            `/api/assignments/${asgId}/respond`,
            'PATCH',
            { action: 'accept' },
            tokenVol1
        );
        await reqJson(
            `/api/assignments/${asgId}/start`,
            'PATCH',
            undefined,
            tokenVol1
        );
        await reqJson(
            `/api/assignments/${asgId}/complete`,
            'PATCH',
            {},
            tokenVol1
        );

        const asgCoordNotifs = await Notification.find({
            orgId: orgAId,
            recipientId: coordA1Id,
            entityType: 'Assignment',
            entityId: asgId,
        }).lean();
        const asgCoordTypes = asgCoordNotifs.map((n) => n.type);
        assert.ok(asgCoordTypes.includes('ASSIGNMENT_CREATED'));
        assert.ok(asgCoordTypes.includes('ASSIGNMENT_ACCEPTED'));
        assert.ok(asgCoordTypes.includes('ASSIGNMENT_STATUS_CHANGED'));
        assert.ok(asgCoordTypes.includes('ASSIGNMENT_COMPLETED'));
        console.log('PASS 21: Assignment workflow integration (volunteer & coordinator)');

        // --- 22. AI processing failure notification ---
        const failedMsg = await Message.create({
            orgId: orgAId,
            sessionId: 'f'.repeat(64),
            rawText: 'Private victim phone 9999999999 trapped in basement',
            status: 'pending',
        });
        await assert.rejects(
            () =>
                processEmergencyMessage(failedMsg._id.toString(), {
                    extractEmergencyInfo: async () => {
                        throw new Error('AI extraction timed out');
                    },
                }),
            /timed out/
        );
        const procFailNotif = await Notification.findOne({
            orgId: orgAId,
            recipientId: coordA1Id,
            type: 'PROCESSING_FAILED',
            entityId: failedMsg._id,
        }).lean();
        assert.ok(procFailNotif);
        assert.ok(!procFailNotif.message.includes('9999999999'));
        console.log('PASS 22: AI processing failure notification without leaking victim text');

        console.log('\nALL NOTIFICATION DELIVERY TESTS PASSED');
    } finally {
        for (const ws of openSockets) {
            try {
                ws.close();
            } catch {
                // ignore
            }
        }
        await worker.close();
        await testNotifQueue.obliterate({ force: true }).catch(() => {});
        await testNotifQueue.close();
        await closeSocketServer();
        httpServer.close();
        await Notification.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Assignment.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Message.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Incident.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Volunteer.deleteMany({ phone: phone1 });
        await VolunteerInvite.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await User.deleteMany({
            email: { $in: [coordA1Email, coordA2Email, coordBEmail, vol1Email] },
        });
        await Organization.deleteMany({ slug: { $in: [orgSlugA, orgSlugB] } });
        await notificationQueue.close();
        await emergencyQueue.close();
        if (redisConnection.status !== 'end') await redisConnection.quit();
        await mongoose.disconnect();
    }
};

runTests().catch((err) => {
    console.error('NOTIFICATION DELIVERY TEST FAILED:', err);
    process.exit(1);
});
