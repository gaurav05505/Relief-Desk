import dotenv from 'dotenv';
import path from 'path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';

import { createRequire } from 'node:module';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
const requireFromBackend = createRequire(import.meta.url);
const { io: ioClient } = requireFromBackend('../../../frontend/node_modules/socket.io-client/dist/socket.io.js');

const { default: app } = await import('../app.js');
const { default: Organization } = await import('../models/Organization.model.js');
const { default: User } = await import('../models/User.model.js');
const { default: Volunteer } = await import('../models/Volunteer.model.js');
const { default: VolunteerInvite } = await import('../models/VolunteerInvite.model.js');
const { default: Incident } = await import('../models/Incident.model.js');
const { default: Assignment } = await import('../models/Assignment.model.js');
const { default: Notification } = await import('../models/Notification.model.js');
const { default: ResourceFulfillment } = await import('../models/ResourceFulfillment.model.js');
const { default: Message } = await import('../models/Message.model.js');
const { default: notificationQueue } = await import('../queues/notification.queue.js');
const { default: emergencyQueue } = await import('../queues/emergency.queue.js');
const { default: redisConnection } = await import('../config/redis.config.js');
const { createNotificationWorker } = await import(
    '../worker/notification.worker.js'
);
const { initSocketServer, closeSocketServer } = await import('../realtime/socket.js');

const connectSocketIO = (port, token = null) =>
    new Promise((resolve, reject) => {
        const client = ioClient(`http://127.0.0.1:${port}`, {
            auth: token ? { token } : undefined,
            transports: ['websocket'],
            reconnection: false,
            forceNew: true,
        });
        const events = [];
        const timer = setTimeout(() => {
            client.disconnect();
            reject(new Error('Socket.IO connect timeout'));
        }, 5000);

        client.on('connect', () => {
            clearTimeout(timer);
            resolve({
                ws: client,
                events,
                emitWithAck: (event, payload) =>
                    new Promise((resAck, rejAck) => {
                        const t = setTimeout(() => rejAck(new Error(`Ack timeout for ${event}`)), 4000);
                        client.emit(event, payload, (resp) => {
                            clearTimeout(t);
                            resAck(resp);
                        });
                    }),
            });
        });

        client.on('connect_error', (err) => {
            clearTimeout(timer);
            reject(err);
        });

        client.onAny((eventName, payload) => {
            events.push({ eventName, payload });
        });
    });

const runTests = async () => {
    await mongoose.connect(
        process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/RD'
    );
    await Promise.all([
        Assignment.syncIndexes(),
        Volunteer.syncIndexes(),
        Incident.syncIndexes(),
        ResourceFulfillment.syncIndexes(),
        Notification.syncIndexes(),
    ]);

    // Run BullMQ notification worker in-process so persisted notifications are tested end-to-end
    const notifWorker = createNotificationWorker();

    const server = http.createServer(app);
    initSocketServer(server);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    const tag = Date.now();
    const pw = 'VolunteerPass123!';
    const adminAEmail = `vs_coord_a_${tag}@example.com`;
    const adminBEmail = `vs_coord_b_${tag}@example.com`;
    const orgSlugA = `vs-org-a-${tag}`;
    const orgSlugB = `vs-org-b-${tag}`;
    const v1Email = `vs_vol_1_${tag}@example.com`;
    const v2Email = `vs_vol_2_${tag}@example.com`;
    const phones = [1, 2, 3].map((n) => `+917${n}${String(tag).slice(-8)}`);

    const reqJson = async (urlPath, method, body, token) => {
        const headers = { 'content-type': 'application/json' };
        if (token) headers.authorization = `Bearer ${token}`;
        const res = await fetch(`${base}${urlPath}`, {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const text = await res.text();
        let data;
        try {
            data = JSON.parse(text);
        } catch {
            data = { raw: text };
        }
        return { status: res.status, data };
    };

    const pollFor = async (fn, timeoutMs = 8000) => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
            const val = await fn();
            if (val) return val;
            await new Promise((r) => setTimeout(r, 150));
        }
        return null;
    };

    let orgAId;
    let orgBId;

    try {
        // 1. Setup Coordinator A & Coordinator B
        const regAdminA = await reqJson('/api/auth/register', 'POST', {
            name: 'VS Coord A',
            email: adminAEmail,
            password: pw,
            organizationName: 'VS Relief Org A',
            organizationSlug: orgSlugA,
            region: 'Greater Noida',
        });
        assert.equal(regAdminA.status, 201);
        const tokenAdminA = regAdminA.data.token;
        orgAId = regAdminA.data.organization.id;

        const regAdminB = await reqJson('/api/auth/register', 'POST', {
            name: 'VS Coord B',
            email: adminBEmail,
            password: pw,
            organizationName: 'VS Relief Org B',
            organizationSlug: orgSlugB,
            region: 'Delhi',
        });
        assert.equal(regAdminB.status, 201);
        const tokenAdminB = regAdminB.data.token;
        orgBId = regAdminB.data.organization.id;

        // Coordinator login check
        const coordLogin = await reqJson('/api/auth/login', 'POST', {
            email: adminAEmail,
            password: pw,
        });
        assert.equal(coordLogin.status, 200);
        assert.ok(coordLogin.data.token);
        console.log('PASS 1: Coordinator registration and login');

        // 2. Invitation token generation, listing, revocation, expiration, maxUses
        const invActive = await reqJson(
            '/api/volunteers/invitations',
            'POST',
            { orgId: orgAId, maxUses: 2, expiresInHours: 24 },
            tokenAdminA
        );
        assert.equal(invActive.status, 201);
        const activeInviteToken = invActive.data.data.inviteToken;

        const invRevokeTarget = await reqJson(
            '/api/volunteers/invitations',
            'POST',
            { orgId: orgAId, maxUses: 1, expiresInHours: 24 },
            tokenAdminA
        );
        assert.equal(invRevokeTarget.status, 201);
        const revokedInviteToken = invRevokeTarget.data.data.inviteToken;
        const revokeInvId = invRevokeTarget.data.data.invitationId;

        const listInv = await reqJson('/api/volunteers/invitations', 'GET', undefined, tokenAdminA);
        assert.equal(listInv.status, 200);
        assert.ok(listInv.data.data.some((i) => String(i.id) === String(revokeInvId)));

        const revokeRes = await reqJson(
            `/api/volunteers/invitations/${revokeInvId}/revoke`,
            'PATCH',
            {},
            tokenAdminA
        );
        assert.equal(revokeRes.status, 200);
        assert.ok(revokeRes.data.data.revokedAt);

        // Expired invite token directly in DB via existing invitation + updated expiresAt
        const invExpiredTarget = await reqJson(
            '/api/volunteers/invitations',
            'POST',
            { orgId: orgAId, maxUses: 1, expiresInHours: 24 },
            tokenAdminA
        );
        const expiredInviteToken = invExpiredTarget.data.data.inviteToken;
        await VolunteerInvite.updateOne(
            { _id: invExpiredTarget.data.data.invitationId },
            { $set: { expiresAt: new Date(Date.now() - 60_000) } }
        );

        // Invalid token -> 400
        assert.equal(
            (await reqJson('/api/volunteers/register', 'POST', {
                name: 'Bad Invite Vol',
                email: `bad_${tag}@example.com`,
                password: pw,
                phone: phones[2],
                inviteToken: 'invalid-token-value-123456',
                equipment: ['first_aid_kit'],
                location: { longitude: 77.5, latitude: 28.47 },
            })).status,
            400
        );
        // Revoked token -> 400
        assert.equal(
            (await reqJson('/api/volunteers/register', 'POST', {
                name: 'Revoked Invite Vol',
                email: `rev_${tag}@example.com`,
                password: pw,
                phone: phones[2],
                inviteToken: revokedInviteToken,
                equipment: ['first_aid_kit'],
                location: { longitude: 77.5, latitude: 28.47 },
            })).status,
            400
        );
        // Expired token -> 400
        assert.equal(
            (await reqJson('/api/volunteers/register', 'POST', {
                name: 'Expired Invite Vol',
                email: `exp_${tag}@example.com`,
                password: pw,
                phone: phones[2],
                inviteToken: expiredInviteToken,
                equipment: ['first_aid_kit'],
                location: { longitude: 77.5, latitude: 28.47 },
            })).status,
            400
        );
        console.log('PASS 2: Invite generation, listing, revocation, invalid/expired rejection');

        // 3. Valid Volunteer registration (starts offline, verifiedCapacity === null) + Volunteer login + maxUses exhaustion
        const regV1 = await reqJson('/api/volunteers/register', 'POST', {
            name: 'Aarav Sharma',
            email: v1Email,
            password: pw,
            phone: phones[0],
            inviteToken: activeInviteToken,
            skills: ['first_aid', 'water_rescue'],
            equipment: ['boat', 'medical_kit'],
            declaredCapacity: { medical: 3, boat: 1, water: 20 },
            location: { longitude: 77.501, latitude: 28.471 },
            locationText: 'Knowledge Park III, Greater Noida',
        });
        assert.equal(regV1.status, 201);
        assert.equal(regV1.data.volunteer.availability, 'offline');
        assert.equal(regV1.data.volunteer.verifiedCapacity, null);
        assert.deepEqual(regV1.data.volunteer.declaredCapacity, { medical: 3, boat: 1, water: 20 });
        assert.equal(regV1.data.volunteer.locationText, 'Knowledge Park III, Greater Noida');
        const v1Id = regV1.data.volunteer.id;

        const regV2 = await reqJson('/api/volunteers/register', 'POST', {
            name: 'Meera Nair',
            email: v2Email,
            password: pw,
            phone: phones[1],
            inviteToken: activeInviteToken,
            skills: ['triage'],
            equipment: ['vehicle'],
            declaredCapacity: { transport: 4 },
            location: { longitude: 77.505, latitude: 28.475 },
            locationText: 'Pari Chowk, Greater Noida',
        });
        assert.equal(regV2.status, 201);
        const v2Id = regV2.data.volunteer.id;

        // 3rd use on maxUses=2 invite should fail -> 400
        assert.equal(
            (await reqJson('/api/volunteers/register', 'POST', {
                name: 'Exhausted Invite Vol',
                email: `exh_${tag}@example.com`,
                password: pw,
                phone: phones[2],
                inviteToken: activeInviteToken,
                equipment: ['radio'],
                location: { longitude: 77.5, latitude: 28.47 },
            })).status,
            400
        );

        // Volunteer login
        const loginV1 = await reqJson('/api/volunteers/login', 'POST', {
            email: v1Email,
            password: pw,
        });
        assert.equal(loginV1.status, 200);
        const tokenV1 = loginV1.data.token;

        const loginV2 = await reqJson('/api/volunteers/login', 'POST', {
            email: v2Email,
            password: pw,
        });
        assert.equal(loginV2.status, 200);
        const tokenV2 = loginV2.data.token;

        // Coordinator cannot login on volunteer login endpoint (returns 401 Invalid email or password)
        assert.equal(
            (await reqJson('/api/volunteers/login', 'POST', {
                email: adminAEmail,
                password: pw,
            })).status,
            401
        );
        console.log('PASS 3: Volunteer registration (starts offline), login, maxUses guard');

        // 4. Strict RBAC: Unauthenticated 401 & Volunteer blocked 403 from Coordinator endpoints
        assert.equal((await reqJson('/api/volunteers/me', 'GET')).status, 401);
        assert.equal((await reqJson('/api/volunteers', 'GET', undefined, tokenV1)).status, 403);
        assert.equal((await reqJson(`/api/volunteers/${v1Id}`, 'GET', undefined, tokenV1)).status, 403);
        assert.equal((await reqJson('/api/volunteers/invitations', 'GET', undefined, tokenV1)).status, 403);
        assert.equal((await reqJson('/api/volunteers/invitations', 'POST', { orgId: orgAId }, tokenV1)).status, 403);
        assert.equal((await reqJson('/api/incidents', 'GET', undefined, tokenV1)).status, 403);
        assert.equal((await reqJson('/api/audit-logs', 'GET', undefined, tokenV1)).status, 403);
        assert.equal(
            (await reqJson(`/api/volunteers/${v1Id}/verified-capacity`, 'PATCH', {
                verifiedCapacity: { boat: 10 },
            }, tokenV1)).status,
            403
        );
        // Cross-org coordinator cannot view Org A volunteers -> 403
        assert.equal(
            (await reqJson(`/api/volunteers/${v1Id}`, 'GET', undefined, tokenAdminB)).status,
            403
        );
        console.log('PASS 4: RBAC isolation (401 unauth, 403 volunteer on coordinator APIs, cross-org 403)');

        // 5. Volunteer self-service profile update & verifiedCapacity isolation + Availability update
        const rejectVerifiedCap = await reqJson(
            '/api/volunteers/me',
            'PATCH',
            { verifiedCapacity: { medical: 99 } },
            tokenV1
        );
        assert.equal(rejectVerifiedCap.status, 400);

        const profileUpdate = await reqJson(
            '/api/volunteers/me',
            'PATCH',
            {
                skills: ['first_aid', 'water_rescue', 'cpr'],
                equipment: ['boat', 'medical_kit', 'rope'],
                declaredCapacity: { medical: 5, boat: 1 },
                locationText: 'Alpha II, Greater Noida',
            },
            tokenV1
        );
        assert.equal(profileUpdate.status, 200);
        assert.deepEqual(profileUpdate.data.volunteer.skills, ['first_aid', 'water_rescue', 'cpr']);
        assert.equal(profileUpdate.data.volunteer.verifiedCapacity, null);

        // Coordinator verifies capacity (separate coordinator-only endpoint)
        const verifyCapRes = await reqJson(
            `/api/volunteers/${v1Id}/verified-capacity`,
            'PATCH',
            { verifiedCapacity: { rescue: 4, boat: 1, medical: 3 } },
            tokenAdminA
        );
        assert.equal(verifyCapRes.status, 200);
        assert.deepEqual(verifyCapRes.data.data.verifiedCapacity, {
            rescue: 4,
            boat: 1,
            medical: 3,
        });

        // Availability offline -> available -> busy -> available
        assert.equal(
            (await reqJson('/api/volunteers/me/availability', 'PATCH', { availability: 'available' }, tokenV1)).status,
            200
        );
        assert.equal(
            (await reqJson('/api/volunteers/me/availability', 'PATCH', { availability: 'busy' }, tokenV1)).status,
            200
        );
        assert.equal(
            (await reqJson('/api/volunteers/me/availability', 'PATCH', { availability: 'available' }, tokenV1)).status,
            200
        );
        assert.equal(
            (await reqJson('/api/volunteers/me/availability', 'PATCH', { availability: 'available' }, tokenV2)).status,
            200
        );
        console.log('PASS 5: Volunteer self-update, verifiedCapacity isolation, coordinator capacity verification, availability toggles');

        // 6. Coordinator views org volunteers with filters + Create incident + Create Assignment + Persisted Notification
        const inc = await Incident.create({
            orgId: orgAId,
            type: 'flood',
            urgency: 'critical',
            summary: 'Submerged lower road near Alpha Metro',
            locationText: 'Alpha Metro, Greater Noida',
            location: { type: 'Point', coordinates: [77.502, 28.472] },
            trappedCount: { reported: 5, verified: 5 },
            affectedCount: { reported: 5, verified: 5 },
            requiredEquipment: ['boat'],
            requiredSkills: ['water_rescue'],
            status: 'awaiting_volunteer',
        });

        const orgVolsRes = await reqJson(
            `/api/volunteers?incidentId=${inc._id}&availability=available`,
            'GET',
            undefined,
            tokenAdminA
        );
        assert.equal(orgVolsRes.status, 200);
        const v1Entry = orgVolsRes.data.data.find((v) => v.id === v1Id);
        assert.ok(v1Entry);
        assert.equal(typeof v1Entry.distanceMeters, 'number');
        assert.ok(v1Entry.matchedEquipment.includes('boat'));

        // Volunteer cannot create assignment -> 403
        assert.equal(
            (await reqJson('/api/assignments', 'POST', { incidentId: inc._id, volunteerId: v1Id }, tokenV1)).status,
            403
        );

        // Coordinator assigns incident to V1
        const assignV1Res = await reqJson(
            '/api/assignments',
            'POST',
            { incidentId: inc._id, volunteerId: v1Id },
            tokenAdminA
        );
        assert.equal(assignV1Res.status, 201);
        const asg1Id = assignV1Res.data.data._id;

        // Verify persisted ASSIGNMENT_OFFERED notification reaches V1
        const notifDoc = await pollFor(async () => {
            const listRes = await reqJson('/api/notifications?limit=20', 'GET', undefined, tokenV1);
            if (listRes.status !== 200) return null;
            return listRes.data.data.find(
                (n) =>
                    n.type === 'ASSIGNMENT_OFFERED' &&
                    (String(n.entityId) === String(asg1Id) ||
                        String(n.metadata?.assignmentId) === String(asg1Id))
            );
        });
        assert.ok(notifDoc, 'Expected persisted ASSIGNMENT_OFFERED notification for volunteer V1');

        // Verify coordinator received VOLUNTEER_AVAILABILITY_CHANGED notification from Pass 5
        const coordNotifRes = await reqJson('/api/notifications?limit=20', 'GET', undefined, tokenAdminA);
        assert.equal(coordNotifRes.status, 200);
        assert.ok(
            coordNotifRes.data.data.some((n) => n.type === 'VOLUNTEER_AVAILABILITY_CHANGED'),
            'Expected coordinator to receive VOLUNTEER_AVAILABILITY_CHANGED notification'
        );

        const markReadRes = await reqJson(
            `/api/notifications/${notifDoc._id}/read`,
            'PATCH',
            {},
            tokenV1
        );
        assert.equal(markReadRes.status, 200);
        console.log('PASS 6: Org volunteer directory + incident distance matching + persisted notification & mark read');

        // 7. Cross-volunteer isolation + Reject with reason + Accept + Availability guard + Start + Resource fulfillment + Complete
        assert.equal(
            (await reqJson(`/api/assignments/${asg1Id}/respond`, 'PATCH', { action: 'accept' }, tokenV2)).status,
            403
        );

        // V1 rejects first offer with reason
        const rejectRes = await reqJson(
            `/api/assignments/${asg1Id}/respond`,
            'PATCH',
            { action: 'reject', rejectionReason: 'Boat fuel tank maintenance required' },
            tokenV1
        );
        assert.equal(rejectRes.status, 200);
        assert.equal(rejectRes.data.data.status, 'rejected');

        // Duplicate respond on rejected assignment -> 409
        assert.equal(
            (await reqJson(`/api/assignments/${asg1Id}/respond`, 'PATCH', { action: 'accept' }, tokenV1)).status,
            409
        );

        // Coordinator creates new offer to V1 -> Accept -> Start
        const assign2Res = await reqJson(
            '/api/assignments',
            'POST',
            { incidentId: inc._id, volunteerId: v1Id },
            tokenAdminA
        );
        assert.equal(assign2Res.status, 201);
        const asg2Id = assign2Res.data.data._id;

        const acceptRes = await reqJson(
            `/api/assignments/${asg2Id}/respond`,
            'PATCH',
            { action: 'accept' },
            tokenV1
        );
        assert.equal(acceptRes.status, 200);
        assert.equal(acceptRes.data.data.status, 'accepted');

        // Volunteer cannot toggle themselves back to 'available' while accepted/in_progress assignment is active -> 409
        assert.equal(
            (await reqJson('/api/volunteers/me/availability', 'PATCH', { availability: 'available' }, tokenV1)).status,
            409
        );

        const startRes = await reqJson(`/api/assignments/${asg2Id}/start`, 'PATCH', {}, tokenV1);
        assert.equal(startRes.status, 200);
        assert.equal(startRes.data.data.status, 'in_progress');

        // Resource fulfillment: V1 submits supplies -> remains pending; V1 blocked from verify (403); Coord verifies (200)
        const fulfillRes = await reqJson(
            `/api/incidents/${inc._id}/fulfillments`,
            'POST',
            {
                resourceType: 'drinking_water',
                quantity: 12,
                unit: 'liters',
                assignmentId: asg2Id,
                notes: 'Delivered clean bottled water packs',
            },
            tokenV1
        );
        assert.equal(fulfillRes.status, 201);
        const fulfillmentId = fulfillRes.data.data._id;
        assert.equal(fulfillRes.data.data.status, 'pending');

        assert.equal(
            (await reqJson(`/api/incidents/${inc._id}/fulfillments/${fulfillmentId}/verify`, 'PATCH', {}, tokenV1)).status,
            403
        );
        const coordVerifyFulfill = await reqJson(
            `/api/incidents/${inc._id}/fulfillments/${fulfillmentId}/verify`,
            'PATCH',
            {},
            tokenAdminA
        );
        assert.equal(coordVerifyFulfill.status, 200);
        assert.equal(coordVerifyFulfill.data.data.status, 'verified');

        // Complete rescue
        const completeRes = await reqJson(
            `/api/assignments/${asg2Id}/complete`,
            'PATCH',
            {
                verifiedRescuedCount: 5,
                verifiedFulfilledResources: [{ resource: 'medical_kit', quantity: 2, unit: 'kits' }],
            },
            tokenV1
        );
        assert.equal(completeRes.status, 200);
        assert.equal(completeRes.data.data.status, 'completed');

        // Verify volunteer is back to available after completion
        const meAfterComplete = await reqJson('/api/volunteers/me', 'GET', undefined, tokenV1);
        assert.equal(meAfterComplete.status, 200);
        assert.equal(meAfterComplete.data.volunteer.availability, 'available');
        assert.equal(meAfterComplete.data.volunteer.activeAssignmentId, null);

        // Verify cancelled assignment cannot be accepted
        const assign3Res = await reqJson(
            '/api/assignments',
            'POST',
            { incidentId: inc._id, volunteerId: v2Id },
            tokenAdminA
        );
        assert.equal(assign3Res.status, 201);
        const asg3Id = assign3Res.data.data._id;

        const cancelRes = await reqJson(
            `/api/assignments/${asg3Id}/cancel`,
            'PATCH',
            { cancellationReason: 'Incident resolved before dispatch' },
            tokenAdminA
        );
        assert.equal(cancelRes.status, 200);
        assert.equal(
            (await reqJson(`/api/assignments/${asg3Id}/respond`, 'PATCH', { action: 'accept' }, tokenV2)).status,
            409
        );
        console.log('PASS 7: Full volunteer assignment lifecycle, isolation, active-rescue availability lock, resource fulfillment verification, cancellation guard');

        // 8. Socket.IO live location tracking, offline guard, org isolation & optional Victim GPS
        const coordASock = await connectSocketIO(port, tokenAdminA);
        const coordBSock = await connectSocketIO(port, tokenAdminB);
        const vol1Sock = await connectSocketIO(port, tokenV1);
        const coordCSock = await connectSocketIO(port, tokenAdminA);

        // Non-volunteer socket cannot send volunteer location updates
        const nonVolAck = await coordCSock.emitWithAck('volunteer:location:update', {
            longitude: 77.51,
            latitude: 28.48,
        });
        assert.equal(nonVolAck.ok, false);
        assert.equal(nonVolAck.code, 'FORBIDDEN');

        // Out-of-bounds coordinates rejected
        const badCoordAck = await vol1Sock.emitWithAck('volunteer:location:update', {
            longitude: 77.51,
            latitude: 999,
        });
        assert.equal(badCoordAck.ok, false);
        assert.equal(badCoordAck.code, 'INVALID_COORDINATES');

        // Valid live update while V1 is 'available' updates DB + notifies Org A only
        const liveAck = await vol1Sock.emitWithAck('volunteer:location:update', {
            longitude: 77.5123,
            latitude: 28.4812,
        });
        assert.equal(liveAck.ok, true);
        assert.deepEqual(liveAck.location.coordinates, [77.5123, 28.4812]);

        const orgALocEvt = await pollFor(
            async () =>
                coordASock.events.find((e) => e.eventName === 'volunteer:location:updated') ||
                null,
            4000
        );
        assert.ok(orgALocEvt, 'Expected Org A coordinator to receive volunteer:location:updated');
        assert.deepEqual(orgALocEvt.payload.location.coordinates, [77.5123, 28.4812]);
        assert.equal(
            coordBSock.events.some((e) => e.eventName === 'volunteer:location:updated'),
            false,
            'Org B must NOT receive Org A volunteer location updates'
        );

        // Switching volunteer to offline stops Socket.IO live location updates
        assert.equal(
            (await reqJson('/api/volunteers/me/availability', 'PATCH', { availability: 'offline' }, tokenV1)).status,
            200
        );
        const offlineAck = await vol1Sock.emitWithAck('volunteer:location:update', {
            longitude: 77.59,
            latitude: 28.59,
        });
        assert.equal(offlineAck.ok, false);
        assert.equal(offlineAck.code, 'VOLUNTEER_OFFLINE');

        coordASock.ws.close();
        coordBSock.ws.close();
        vol1Sock.ws.close();
        coordCSock.ws.close();

        // Optional Victim GPS coordinates & public org-context endpoint
        const orgCtxRes = await reqJson(`/api/messages/org-context?orgSlug=${orgSlugA}`, 'GET');
        assert.equal(orgCtxRes.status, 200);
        assert.equal(orgCtxRes.data.data.slug, orgSlugA);
        assert.equal(orgCtxRes.data.data.volunteers, undefined);

        const msgWithGps = await reqJson('/api/messages', 'POST', {
            orgSlug: orgSlugA,
            rawText: 'Trapped on second floor near Knowledge Park bus stand',
            location: { latitude: 28.4751, longitude: 77.5032 },
            locationText: 'Knowledge Park III Bus Stand',
        });
        assert.equal(msgWithGps.status, 201);
        const savedGpsMsg = await Message.findById(msgWithGps.data.data.messageId).lean();
        assert.deepEqual(savedGpsMsg.victimLocation.coordinates, [77.5032, 28.4751]);
        assert.equal(savedGpsMsg.locationText, 'Knowledge Park III Bus Stand');

        const msgWithoutGps = await reqJson('/api/messages', 'POST', {
            orgSlug: orgSlugA,
            rawText: 'Need water packs near main gate',
        });
        assert.equal(msgWithoutGps.status, 201);

        const msgBadGps = await reqJson('/api/messages', 'POST', {
            orgSlug: orgSlugA,
            rawText: 'Need help',
            location: { latitude: 120, longitude: 77.5 },
        });
        assert.equal(msgBadGps.status, 400);
        console.log('PASS 8: Socket.IO live location tracking, offline guard, org isolation & optional Victim GPS');

        console.log('\nALL 8 VOLUNTEER & LIVE LOCATION TEST SUITES PASSED');
    } finally {
        await closeSocketServer();
        server.close();
        await notifWorker.close();
        await Message.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await ResourceFulfillment.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Notification.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Assignment.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Incident.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Volunteer.deleteMany({ phone: { $in: phones } });
        await VolunteerInvite.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await User.deleteMany({ email: { $in: [adminAEmail, adminBEmail, v1Email, v2Email] } });
        await Organization.deleteMany({ slug: { $in: [orgSlugA, orgSlugB] } });
        await notificationQueue.close();
        await emergencyQueue.close();
        if (redisConnection.status !== 'end') await redisConnection.quit();
        await mongoose.disconnect();
    }
};

runTests().catch((err) => {
    console.error('VOLUNTEER SYSTEM TEST FAILED:', err);
    process.exit(1);
});
