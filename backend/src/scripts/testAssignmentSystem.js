import dotenv from 'dotenv';
import path from 'path';
import http from 'node:http';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const { default: app } = await import('../app.js');
const { default: Organization } = await import('../models/Organization.model.js');
const { default: User } = await import('../models/User.model.js');
const { default: Volunteer } = await import('../models/Volunteer.model.js');
const { default: VolunteerInvite } = await import('../models/VolunteerInvite.model.js');
const { default: Incident } = await import('../models/Incident.model.js');
const { default: Assignment } = await import('../models/Assignment.model.js');
const { default: notificationQueue } = await import('../queues/notification.queue.js');
const { default: emergencyQueue } = await import('../queues/emergency.queue.js');
const { default: redisConnection } = await import('../config/redis.config.js');
const { ASSIGNMENT_EVENTS, publishAssignmentEvent } = await import(
    '../services/notification/assignmentNotification.service.js'
);

const runTests = async () => {
    await mongoose.connect(
        process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/RD'
    );
    await Promise.all([
        Assignment.syncIndexes(),
        Volunteer.syncIndexes(),
        Incident.syncIndexes(),
    ]);

    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    const createdNotifJobIds = [];

    const tag = Date.now();
    const pw = 'Password123!';
    const adminAEmail = `asg_admin_a_${tag}@example.com`;
    const adminBEmail = `asg_admin_b_${tag}@example.com`;
    const orgSlugA = `asg-org-a-${tag}`;
    const orgSlugB = `asg-org-b-${tag}`;
    const v1Email = `asg_v1_${tag}@example.com`;
    const v2Email = `asg_v2_${tag}@example.com`;
    const v3Email = `asg_v3_${tag}@example.com`;
    const vBEmail = `asg_vb_${tag}@example.com`;
    const phones = [1, 2, 3, 4, 5, 6, 7].map(
        (n) => `+913${n}${String(tag).slice(-8)}`
    );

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

    try {
        // Setup Org A & Org B admins
        const regA = await reqJson('/api/auth/register', 'POST', {
            name: 'Coord A',
            email: adminAEmail,
            password: pw,
            organizationName: 'Asg Org A',
            organizationSlug: orgSlugA,
            region: 'Noida',
        });
        const tokenAdminA = regA.data.token;
        orgAId = regA.data.organization.id;

        const regB = await reqJson('/api/auth/register', 'POST', {
            name: 'Coord B',
            email: adminBEmail,
            password: pw,
            organizationName: 'Asg Org B',
            organizationSlug: orgSlugB,
            region: 'Mumbai',
        });
        const tokenAdminB = regB.data.token;
        orgBId = regB.data.organization.id;

        // Create invite & register volunteers via existing APIs
        const invA = await reqJson(
            '/api/volunteers/invitations',
            'POST',
            { orgId: orgAId, maxUses: 10 },
            tokenAdminA
        );
        const invB = await reqJson(
            '/api/volunteers/invitations',
            'POST',
            { orgId: orgBId, maxUses: 5 },
            tokenAdminB
        );

        const regV1 = await reqJson('/api/volunteers/register', 'POST', {
            name: 'Vol One',
            email: v1Email,
            password: pw,
            phone: phones[0],
            inviteToken: invA.data.data.inviteToken,
            equipment: ['boat'],
            location: { longitude: 77.364, latitude: 28.621 },
        });
        const tokenV1 = regV1.data.token;
        const v1Id = regV1.data.volunteer.id;

        const regV2 = await reqJson('/api/volunteers/register', 'POST', {
            name: 'Vol Two',
            email: v2Email,
            password: pw,
            phone: phones[1],
            inviteToken: invA.data.data.inviteToken,
            equipment: ['boat'],
            location: { longitude: 77.3645, latitude: 28.6215 },
        });
        const tokenV2 = regV2.data.token;
        const v2Id = regV2.data.volunteer.id;

        const regV3 = await reqJson('/api/volunteers/register', 'POST', {
            name: 'Vol Three Unsuitable',
            email: v3Email,
            password: pw,
            phone: phones[2],
            inviteToken: invA.data.data.inviteToken,
            equipment: ['supplies'],
            location: { longitude: 77.365, latitude: 28.622 },
        });
        const v3Id = regV3.data.volunteer.id;

        const regVB = await reqJson('/api/volunteers/register', 'POST', {
            name: 'Vol Org B',
            email: vBEmail,
            password: pw,
            phone: phones[3],
            inviteToken: invB.data.data.inviteToken,
            equipment: ['boat'],
            location: { longitude: 72.8777, latitude: 19.076 },
        });
        const vBId = regVB.data.volunteer.id;

        // Mark V1, V2, VB available with verified skills/capacities
        await Volunteer.updateMany(
            { _id: { $in: [v1Id, v2Id, vBId] } },
            {
                $set: {
                    availability: 'available',
                    skills: ['water_rescue', 'boat_operation'],
                    verifiedCapacity: { rescue: 4, boat: 1 },
                    capacityVerifiedAt: new Date(),
                },
            }
        );
        await Volunteer.updateOne(
            { _id: v3Id },
            {
                $set: {
                    availability: 'available',
                    skills: ['distribution'],
                    verifiedCapacity: { food: 5 },
                },
            }
        );

        const vBusy = await Volunteer.create({
            name: 'Busy Vol',
            phone: phones[4],
            equipment: ['boat'],
            skills: ['water_rescue'],
            location: { type: 'Point', coordinates: [77.36, 28.62] },
            availability: 'busy',
            orgId: orgAId,
        });
        const vOffline = await Volunteer.create({
            name: 'Offline Vol',
            phone: phones[5],
            equipment: ['boat'],
            skills: ['water_rescue'],
            location: { type: 'Point', coordinates: [77.36, 28.62] },
            availability: 'offline',
            orgId: orgAId,
        });
        const vAssist = await Volunteer.create({
            name: 'Assist Vol',
            phone: phones[6],
            equipment: ['boat'],
            skills: ['water_rescue'],
            location: { type: 'Point', coordinates: [77.36, 28.62] },
            availability: 'available',
            needsAssistance: true,
            orgId: orgAId,
        });

        const incA1 = await Incident.create({
            orgId: orgAId,
            type: 'flood',
            urgency: 'critical',
            summary: 'Sector 62 flooded apartment',
            locationText: 'Sector 62, Noida',
            location: { type: 'Point', coordinates: [77.3643, 28.6211] },
            trappedCount: { reported: 10, verified: 10 },
            requiredEquipment: ['boat'],
            requiredSkills: ['water_rescue'],
            status: 'awaiting_volunteer',
        });
        const incA2 = await Incident.create({
            orgId: orgAId,
            type: 'flood',
            urgency: 'high',
            summary: 'Sector 63 flooded street',
            locationText: 'Sector 63, Noida',
            location: { type: 'Point', coordinates: [77.373, 28.621] },
            trappedCount: { reported: 4, verified: 4 },
            requiredEquipment: ['boat'],
            requiredSkills: ['water_rescue'],
            status: 'awaiting_volunteer',
        });
        const incB = await Incident.create({
            orgId: orgBId,
            type: 'flood',
            summary: 'Org B flood',
            status: 'awaiting_volunteer',
        });

        // --- ASSIGNMENT CREATION TESTS ---
        // Reject client-supplied orgId tampering
        const tamperRes = await reqJson(
            '/api/assignments',
            'POST',
            { incidentId: incA1._id, volunteerId: v1Id, orgId: orgBId },
            tokenAdminA
        );
        assert.equal(tamperRes.status, 400);

        // Nonexistent incident & volunteer
        assert.equal(
            (await reqJson('/api/assignments', 'POST', { incidentId: new mongoose.Types.ObjectId(), volunteerId: v1Id }, tokenAdminA)).status,
            404
        );
        assert.equal(
            (await reqJson('/api/assignments', 'POST', { incidentId: incA1._id, volunteerId: new mongoose.Types.ObjectId() }, tokenAdminA)).status,
            404
        );

        // Cross-org checks
        assert.equal(
            (await reqJson('/api/assignments', 'POST', { incidentId: incB._id, volunteerId: v1Id }, tokenAdminA)).status,
            403
        );
        assert.equal(
            (await reqJson('/api/assignments', 'POST', { incidentId: incA1._id, volunteerId: vBId }, tokenAdminA)).status,
            403
        );

        // Busy, offline, needsAssistance, unsuitable
        assert.equal(
            (await reqJson('/api/assignments', 'POST', { incidentId: incA1._id, volunteerId: vBusy._id }, tokenAdminA)).status,
            409
        );
        assert.equal(
            (await reqJson('/api/assignments', 'POST', { incidentId: incA1._id, volunteerId: vOffline._id }, tokenAdminA)).status,
            409
        );
        assert.equal(
            (await reqJson('/api/assignments', 'POST', { incidentId: incA1._id, volunteerId: vAssist._id }, tokenAdminA)).status,
            409
        );
        assert.equal(
            (await reqJson('/api/assignments', 'POST', { incidentId: incA1._id, volunteerId: v3Id }, tokenAdminA)).status,
            400
        );

        // Valid assignment creation for V1 -> 201
        const createRes = await reqJson(
            '/api/assignments',
            'POST',
            { incidentId: incA1._id, volunteerId: v1Id },
            tokenAdminA
        );
        assert.equal(createRes.status, 201);
        const asg1Id = createRes.data.data._id;
        createdNotifJobIds.push(
            `assignment-evt-${asg1Id}-assignment.created`,
            `assignment-evt-${asg1Id}-assignment.accepted`,
            `assignment-evt-${asg1Id}-assignment.started`,
            `assignment-evt-${asg1Id}-assignment.completed`
        );

        // Duplicate assignment & already assigned volunteer -> 409
        assert.equal(
            (await reqJson('/api/assignments', 'POST', { incidentId: incA1._id, volunteerId: v1Id }, tokenAdminA)).status,
            409
        );
        assert.equal(
            (await reqJson('/api/assignments', 'POST', { incidentId: incA2._id, volunteerId: v1Id }, tokenAdminA)).status,
            409
        );

        // Concurrent assignment requests on V2 -> 1 succeeds (201), 1 fails (409)
        const [race1, race2] = await Promise.all([
            reqJson('/api/assignments', 'POST', { incidentId: incA1._id, volunteerId: v2Id }, tokenAdminA),
            reqJson('/api/assignments', 'POST', { incidentId: incA2._id, volunteerId: v2Id }, tokenAdminA),
        ]);
        const raceStatuses = [race1.status, race2.status].sort();
        assert.deepEqual(raceStatuses, [201, 409]);
        const asg2Id = race1.status === 201 ? race1.data.data._id : race2.data.data._id;
        createdNotifJobIds.push(
            `assignment-evt-${asg2Id}-assignment.created`,
            `assignment-evt-${asg2Id}-assignment.rejected`
        );
        console.log('PASS: Assignment creation, suitability, org isolation & concurrency checks');

        // --- READ ENDPOINTS & ROLE GUARDS ---
        assert.equal((await reqJson('/api/assignments/volunteer/me', 'GET', undefined, tokenAdminA)).status, 403);
        const volMe = await reqJson('/api/assignments/volunteer/me', 'GET', undefined, tokenV1);
        assert.equal(volMe.status, 200);
        assert.equal(volMe.data.count, 1);

        assert.equal((await reqJson(`/api/assignments/incident/${incA1._id}`, 'GET', undefined, tokenV1)).status, 403);
        assert.equal((await reqJson(`/api/assignments/incident/${incA1._id}`, 'GET', undefined, tokenAdminB)).status, 403);
        const incAsgs = await reqJson(`/api/assignments/incident/${incA1._id}`, 'GET', undefined, tokenAdminA);
        assert.equal(incAsgs.status, 200);

        assert.equal((await reqJson(`/api/assignments/${asg1Id}`, 'GET', undefined, tokenV2)).status, 403);
        assert.equal((await reqJson(`/api/assignments/${asg1Id}`, 'GET', undefined, tokenAdminB)).status, 403);
        assert.equal((await reqJson(`/api/assignments/${asg1Id}`, 'GET', undefined, tokenV1)).status, 200);
        console.log('PASS: Role guards & read endpoints');

        // --- LIFECYCLE TRANSITIONS ---
        // Unauthorized volunteer response
        assert.equal(
            (await reqJson(`/api/assignments/${asg1Id}/respond`, 'PATCH', { action: 'accept' }, tokenV2)).status,
            403
        );
        // Accept -> Start -> Complete
        const accRes = await reqJson(`/api/assignments/${asg1Id}/respond`, 'PATCH', { action: 'accept' }, tokenV1);
        assert.equal(accRes.status, 200);
        assert.equal(accRes.data.data.status, 'accepted');

        const startRes = await reqJson(`/api/assignments/${asg1Id}/start`, 'PATCH', undefined, tokenV1);
        assert.equal(startRes.status, 200);
        assert.equal(startRes.data.data.status, 'in_progress');

        const compRes = await reqJson(`/api/assignments/${asg1Id}/complete`, 'PATCH', {}, tokenV1);
        assert.equal(compRes.status, 200);
        assert.equal(compRes.data.data.status, 'completed');

        // Invalid transition: completed -> in_progress
        assert.equal((await reqJson(`/api/assignments/${asg1Id}/start`, 'PATCH', undefined, tokenV1)).status, 409);

        // Verify volunteer released and resources NOT auto-fulfilled
        const v1PostComp = await Volunteer.findById(v1Id).lean();
        const incPostComp = await Incident.findById(incA1._id).lean();
        assert.equal(v1PostComp.availability, 'available');
        assert.equal(v1PostComp.activeAssignmentId, null);
        assert.equal(incPostComp.rescuedCount, 0);

        // Reject V2's pending assignment -> releases V2, recalculates, blocks rejected -> accepted
        const rejRes = await reqJson(
            `/api/assignments/${asg2Id}/respond`,
            'PATCH',
            { action: 'reject', rejectionReason: 'Engine trouble' },
            tokenV2
        );
        assert.equal(rejRes.status, 200);
        assert.equal(rejRes.data.data.status, 'rejected');
        assert.equal(
            (await reqJson(`/api/assignments/${asg2Id}/respond`, 'PATCH', { action: 'accept' }, tokenV2)).status,
            409
        );
        const v2PostRej = await Volunteer.findById(v2Id).lean();
        assert.equal(v2PostRej.availability, 'available');
        assert.equal(v2PostRej.activeAssignmentId, null);

        // Re-assign V1 then coordinator cancel -> releases V1, recalculates, blocks cancelled -> accepted
        const createRes3 = await reqJson(
            '/api/assignments',
            'POST',
            { incidentId: incA2._id, volunteerId: v1Id },
            tokenAdminA
        );
        assert.equal(createRes3.status, 201);
        const asg3Id = createRes3.data.data._id;
        createdNotifJobIds.push(
            `assignment-evt-${asg3Id}-assignment.created`,
            `assignment-evt-${asg3Id}-assignment.cancelled`
        );

        const canRes = await reqJson(
            `/api/assignments/${asg3Id}/cancel`,
            'PATCH',
            { cancellationReason: 'Incident re-prioritized' },
            tokenAdminA
        );
        assert.equal(canRes.status, 200);
        assert.equal(canRes.data.data.status, 'cancelled');
        assert.equal(
            (await reqJson(`/api/assignments/${asg3Id}/respond`, 'PATCH', { action: 'accept' }, tokenV1)).status,
            409
        );
        const v1PostCan = await Volunteer.findById(v1Id).lean();
        assert.equal(v1PostCan.availability, 'available');
        assert.equal(v1PostCan.activeAssignmentId, null);
        console.log('PASS: Full assignment lifecycle & invalid transition guards');

        // Verify all 6 BullMQ assignment notification events were enqueued with deterministic jobIds
        const expectedJobs = [
            { id: `assignment-evt-${asg1Id}-assignment.created`, eventType: ASSIGNMENT_EVENTS.CREATED },
            { id: `assignment-evt-${asg1Id}-assignment.accepted`, eventType: ASSIGNMENT_EVENTS.ACCEPTED },
            { id: `assignment-evt-${asg1Id}-assignment.started`, eventType: ASSIGNMENT_EVENTS.STARTED },
            { id: `assignment-evt-${asg1Id}-assignment.completed`, eventType: ASSIGNMENT_EVENTS.COMPLETED },
            { id: `assignment-evt-${asg2Id}-assignment.rejected`, eventType: ASSIGNMENT_EVENTS.REJECTED },
            { id: `assignment-evt-${asg3Id}-assignment.cancelled`, eventType: ASSIGNMENT_EVENTS.CANCELLED },
        ];
        for (const expected of expectedJobs) {
            const job = await notificationQueue.getJob(expected.id);
            assert.ok(job, `Missing BullMQ notification job: ${expected.id}`);
            assert.equal(job.data.eventType, expected.eventType);
        }

        // Verify duplicate publish with same assignment + eventType deduplicates on deterministic jobId
        const dupPub = await publishAssignmentEvent({
            eventType: ASSIGNMENT_EVENTS.CANCELLED,
            assignment: canRes.data.data,
        });
        assert.equal(dupPub.queued, true);
        assert.equal(dupPub.jobId, `assignment-evt-${asg3Id}-assignment.cancelled`);
        console.log('PASS: All 6 BullMQ assignment notification events enqueued & deduplicated');

        console.log('\nALL ASSIGNMENT SYSTEM TESTS PASSED');
    } finally {
        server.close();
        for (const jobId of createdNotifJobIds) {
            const job = await notificationQueue.getJob(jobId);
            if (job) await job.remove();
        }
        await Assignment.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Incident.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Volunteer.deleteMany({ phone: { $in: phones } });
        await VolunteerInvite.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await User.deleteMany({ email: { $in: [adminAEmail, adminBEmail, v1Email, v2Email, v3Email, vBEmail] } });
        await Organization.deleteMany({ slug: { $in: [orgSlugA, orgSlugB] } });
        await notificationQueue.close();
        await emergencyQueue.close();
        if (redisConnection.status !== 'end') await redisConnection.quit();
        await mongoose.disconnect();
    }
};

runTests().catch((err) => {
    console.error('ASSIGNMENT SYSTEM TEST FAILED:', err);
    process.exit(1);
});
