import dotenv from 'dotenv';
import path from 'path';
import http from 'node:http';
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
const { default: ResourceFulfillment } = await import(
    '../models/ResourceFulfillment.model.js'
);
const { default: Notification } = await import('../models/Notification.model.js');
const { default: notificationQueue } = await import('../queues/notification.queue.js');
const { default: emergencyQueue } = await import('../queues/emergency.queue.js');
const { default: redisConnection } = await import('../config/redis.config.js');
const { createResourceFulfillment } = await import(
    '../services/incident/resourceFulfillment.service.js'
);

const runTests = async () => {
    await mongoose.connect(
        process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/RD'
    );
    await Promise.all([
        ResourceFulfillment.syncIndexes(),
        Incident.syncIndexes(),
        Assignment.syncIndexes(),
        Volunteer.syncIndexes(),
        Notification.syncIndexes(),
    ]);

    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    const tag = Date.now();
    const pw = 'Password123!';
    const coordAEmail = `rf_coord_a_${tag}@example.com`;
    const coordBEmail = `rf_coord_b_${tag}@example.com`;
    const volA1Email = `rf_va1_${tag}@example.com`;
    const volA2Email = `rf_va2_${tag}@example.com`;
    const orgSlugA = `rf-org-a-${tag}`;
    const orgSlugB = `rf-org-b-${tag}`;
    const phones = [1, 2].map((n) => `+917${n}${String(tag).slice(-8)}`);

    const reqJson = async (urlPath, method, body, token, extraHeaders = {}) => {
        const headers = { 'content-type': 'application/json', ...extraHeaders };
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
        // Setup Org A, Org B, coordinators, and 2 volunteers in Org A
        const regA = await reqJson('/api/auth/register', 'POST', {
            name: 'RF Coord A',
            email: coordAEmail,
            password: pw,
            organizationName: 'RF Org A',
            organizationSlug: orgSlugA,
            region: 'Noida',
        });
        const tokenCoordA = regA.data.token;
        const coordAId = regA.data.user.id;
        orgAId = regA.data.organization.id;

        const regB = await reqJson('/api/auth/register', 'POST', {
            name: 'RF Coord B',
            email: coordBEmail,
            password: pw,
            organizationName: 'RF Org B',
            organizationSlug: orgSlugB,
            region: 'Mumbai',
        });
        const tokenCoordB = regB.data.token;
        orgBId = regB.data.organization.id;

        const invA = await reqJson(
            '/api/volunteers/invitations',
            'POST',
            { orgId: orgAId, maxUses: 5 },
            tokenCoordA
        );

        const regV1 = await reqJson('/api/volunteers/register', 'POST', {
            name: 'Vol A1',
            email: volA1Email,
            password: pw,
            phone: phones[0],
            inviteToken: invA.data.data.inviteToken,
            equipment: ['vehicle'],
            location: { longitude: 77.364, latitude: 28.621 },
        });
        const tokenV1 = regV1.data.token;
        const v1UserId = regV1.data.user.id;
        const v1Id = regV1.data.volunteer.id;

        const regV2 = await reqJson('/api/volunteers/register', 'POST', {
            name: 'Vol A2',
            email: volA2Email,
            password: pw,
            phone: phones[1],
            inviteToken: invA.data.data.inviteToken,
            equipment: ['vehicle'],
            location: { longitude: 77.365, latitude: 28.622 },
        });
        const tokenV2 = regV2.data.token;
        const v2UserId = regV2.data.user.id;
        const v2Id = regV2.data.volunteer.id;

        // Create incident requiring 1000 litres of water (manual requirement)
        const incA = await Incident.create({
            orgId: orgAId,
            type: 'food_water',
            urgency: 'high',
            summary: 'Drinking water shortage in Sector 62',
            locationText: 'Sector 62, Noida',
            location: { type: 'Point', coordinates: [77.3643, 28.6211] },
            requiredResources: [
                {
                    resource: 'water',
                    quantity: 1000,
                    unit: 'litres',
                    priority: 'high',
                    source: 'manual',
                },
            ],
            resourceShortages: [
                {
                    resource: 'water',
                    required: 1000,
                    fulfilled: 0,
                    remaining: 1000,
                    availableCapacity: 0,
                    shortage: 1000,
                    unit: 'litres',
                },
            ],
            status: 'awaiting_volunteer',
            reviewStatus: 'approved',
        });

        const incB = await Incident.create({
            orgId: orgBId,
            type: 'flood',
            urgency: 'high',
            summary: 'Org B flood',
            status: 'open',
            reviewStatus: 'approved',
        });

        const asgV1 = await Assignment.create({
            incidentId: incA._id,
            volunteerId: v1Id,
            orgId: orgAId,
            assignedBy: coordAId,
            status: 'in_progress',
        });
        const asgV2 = await Assignment.create({
            incidentId: incA._id,
            volunteerId: v2Id,
            orgId: orgAId,
            assignedBy: coordAId,
            status: 'in_progress',
        });

        // --- Validation & security guards ---
        assert.equal(
            (await reqJson(`/api/incidents/${incA._id}/fulfillments`, 'POST', { resourceType: 'water', quantity: 0 }, tokenV1)).status,
            400
        );
        assert.equal(
            (await reqJson(`/api/incidents/${incA._id}/fulfillments`, 'POST', { resourceType: 'water', quantity: -50 }, tokenV1)).status,
            400
        );
        assert.equal(
            (await reqJson(`/api/incidents/${incA._id}/fulfillments`, 'POST', { resourceType: 'water', quantity: 100, status: 'verified' }, tokenV1)).status,
            400
        );
        // Cross-org submission rejected
        assert.equal(
            (await reqJson(`/api/incidents/${incB._id}/fulfillments`, 'POST', { resourceType: 'water', quantity: 100 }, tokenV1)).status,
            403
        );
        // Volunteer cannot submit against another volunteer's assignment
        assert.equal(
            (
                await reqJson(
                    `/api/incidents/${incA._id}/fulfillments`,
                    'POST',
                    {
                        resourceType: 'water',
                        quantity: 100,
                        unit: 'litres',
                        assignmentId: asgV2._id,
                    },
                    tokenV1
                )
            ).status,
            403
        );
        console.log('PASS 9 & 10: Cross-org & cross-volunteer assignment protections enforced');

        // --- 1. Volunteer A reports 300 litres water (with idempotency key) ---
        const f1Res = await reqJson(
            `/api/incidents/${incA._id}/fulfillments`,
            'POST',
            {
                resourceType: 'water',
                quantity: 300,
                unit: 'litres',
                assignmentId: asgV1._id,
                notes: 'Delivered first tanker batch',
                idempotencyKey: `f1-${tag}`,
            },
            tokenV1
        );
        assert.equal(f1Res.status, 201);
        assert.equal(f1Res.data.data.status, 'pending');
        const f1Id = f1Res.data.data._id;

        // Duplicate idempotencyKey blocked
        assert.equal(
            (
                await reqJson(
                    `/api/incidents/${incA._id}/fulfillments`,
                    'POST',
                    {
                        resourceType: 'water',
                        quantity: 300,
                        unit: 'litres',
                        idempotencyKey: `f1-${tag}`,
                    },
                    tokenV1
                )
            ).status,
            409
        );

        // Coordinator notified with RESOURCE_FULFILLMENT_REPORTED
        const repNotif = await Notification.findOne({
            orgId: orgAId,
            recipientId: coordAId,
            type: 'RESOURCE_FULFILLMENT_REPORTED',
            entityId: f1Id,
        }).lean();
        assert.ok(repNotif);

        // Volunteer B reports 200 litres water (remains pending)
        const f2Res = await reqJson(
            `/api/incidents/${incA._id}/fulfillments`,
            'POST',
            {
                resourceType: 'water',
                quantity: 200,
                unit: 'litres',
                assignmentId: asgV2._id,
            },
            tokenV2
        );
        assert.equal(f2Res.status, 201);
        const f2Id = f2Res.data.data._id;

        // Pending deliveries MUST NOT increase verified totals
        const incAfterPending = await reqJson(
            `/api/incidents/${incA._id}`,
            'GET',
            undefined,
            tokenCoordA
        );
        assert.equal(incAfterPending.status, 200);
        assert.equal(incAfterPending.data.data.fulfilledResources.length, 0);
        assert.equal(incAfterPending.data.data.pendingFulfillments[0].quantity, 500);
        assert.equal(
            incAfterPending.data.data.resourceShortages.find((r) => r.resource === 'water').remaining,
            1000
        );
        console.log('PASS 1 & 5: Delivery reported as pending without increasing verified totals');

        // --- 2 & 15. List, pagination & filtering ---
        const listPending = await reqJson(
            `/api/incidents/${incA._id}/fulfillments?status=pending&resourceType=water&page=1&limit=1`,
            'GET',
            undefined,
            tokenCoordA
        );
        assert.equal(listPending.status, 200);
        assert.equal(listPending.data.data.length, 1);
        assert.equal(listPending.data.pagination.total, 2);
        assert.equal(listPending.data.pagination.totalPages, 2);

        // Volunteer list is scoped to their own submissions
        const listVol1 = await reqJson(
            `/api/incidents/${incA._id}/fulfillments`,
            'GET',
            undefined,
            tokenV1
        );
        assert.equal(listVol1.status, 200);
        assert.equal(listVol1.data.pagination.total, 1);
        assert.equal(listVol1.data.data[0]._id, f1Id);
        // Volunteer 1 cannot view Volunteer 2's fulfillment details
        assert.equal(
            (await reqJson(`/api/incidents/${incA._id}/fulfillments/${f2Id}`, 'GET', undefined, tokenV1)).status,
            403
        );
        console.log('PASS 2 & 15: Listing, pagination, filtering & volunteer ownership');

        // --- 8. Unauthorized volunteer cannot verify or reject ---
        assert.equal(
            (await reqJson(`/api/incidents/${incA._id}/fulfillments/${f1Id}/verify`, 'PATCH', {}, tokenV1)).status,
            403
        );
        assert.equal(
            (await reqJson(`/api/incidents/${incA._id}/fulfillments/${f1Id}/reject`, 'PATCH', { rejectionReason: 'nope' }, tokenV1)).status,
            403
        );

        // --- 3, 4 & 7. Verify f1 (300L) & prevent double counting ---
        const verify1 = await reqJson(
            `/api/incidents/${incA._id}/fulfillments/${f1Id}/verify`,
            'PATCH',
            {},
            tokenCoordA
        );
        assert.equal(verify1.status, 200);
        assert.equal(verify1.data.data.status, 'verified');
        assert.equal(verify1.data.data.verifiedBy._id, coordAId);
        assert.ok(verify1.data.data.verifiedAt);

        const waterShortage1 = verify1.data.incidentResources.resourceShortages.find(
            (r) => r.resource === 'water'
        );
        assert.equal(waterShortage1.required, 1000);
        assert.equal(waterShortage1.fulfilled, 300);
        assert.equal(waterShortage1.remaining, 700);

        // Repeated verification -> 409, no double-count
        assert.equal(
            (await reqJson(`/api/incidents/${incA._id}/fulfillments/${f1Id}/verify`, 'PATCH', {}, tokenCoordA)).status,
            409
        );
        const incAfterRepeatVerify = await reqJson(
            `/api/incidents/${incA._id}`,
            'GET',
            undefined,
            tokenCoordA
        );
        assert.equal(
            incAfterRepeatVerify.data.data.fulfillmentSummary.byResource.water.verifiedFulfilled,
            300
        );
        assert.equal(
            incAfterRepeatVerify.data.data.fulfillmentSummary.byResource.water.pendingReported,
            200
        );
        assert.equal(
            incAfterRepeatVerify.data.data.fulfillmentSummary.byResource.water.remaining,
            700
        );

        // Volunteer notified RESOURCE_FULFILLMENT_VERIFIED
        const verNotif = await Notification.findOne({
            orgId: orgAId,
            recipientId: v1UserId,
            type: 'RESOURCE_FULFILLMENT_VERIFIED',
            entityId: f1Id,
        }).lean();
        assert.ok(verNotif);
        console.log('PASS 3, 4, 7 & 8: Verification, accounting (300 verified / 200 pending / 700 remaining) & RBAC');

        // --- 6. Rejected fulfillment does not affect totals ---
        const fRejectRes = await reqJson(
            `/api/incidents/${incA._id}/fulfillments`,
            'POST',
            { resourceType: 'water', quantity: 500, unit: 'litres' },
            tokenV1
        );
        const fRejId = fRejectRes.data.data._id;

        // Missing rejection reason -> 400
        assert.equal(
            (await reqJson(`/api/incidents/${incA._id}/fulfillments/${fRejId}/reject`, 'PATCH', {}, tokenCoordA)).status,
            400
        );

        const rejOk = await reqJson(
            `/api/incidents/${incA._id}/fulfillments/${fRejId}/reject`,
            'PATCH',
            { rejectionReason: 'Water contaminated Bearer token_secret_123' },
            tokenCoordA
        );
        assert.equal(rejOk.status, 200);
        assert.equal(rejOk.data.data.status, 'rejected');

        const rejNotif = await Notification.findOne({
            orgId: orgAId,
            recipientId: v1UserId,
            type: 'RESOURCE_FULFILLMENT_REJECTED',
            entityId: fRejId,
        }).lean();
        assert.ok(rejNotif);
        assert.ok(!rejNotif.metadata.rejectionReason.includes('token_secret_123'));

        const incAfterReject = await Incident.findById(incA._id).lean();
        assert.equal(incAfterReject.fulfilledResources[0].quantity, 300);
        console.log('PASS 6: Rejected fulfillment does not affect verified totals & sanitizes notification');

        // --- 14. Cancellation rules ---
        // Cannot cancel already verified f1 -> 409
        assert.equal(
            (
                await reqJson(
                    `/api/incidents/${incA._id}/fulfillments/${f1Id}/cancel`,
                    'PATCH',
                    { cancellationReason: 'Try cancel verified' },
                    tokenCoordA
                )
            ).status,
            409
        );

        const fCancelCreate = await reqJson(
            `/api/incidents/${incA._id}/fulfillments`,
            'POST',
            { resourceType: 'water', quantity: 150, unit: 'litres' },
            tokenV1
        );
        const fCanId = fCancelCreate.data.data._id;

        // Volunteer 2 cannot cancel Volunteer 1's fulfillment -> 403
        assert.equal(
            (
                await reqJson(
                    `/api/incidents/${incA._id}/fulfillments/${fCanId}/cancel`,
                    'PATCH',
                    {},
                    tokenV2
                )
            ).status,
            403
        );

        const canOk = await reqJson(
            `/api/incidents/${incA._id}/fulfillments/${fCanId}/cancel`,
            'PATCH',
            { cancellationReason: 'Truck broke down' },
            tokenV1
        );
        assert.equal(canOk.status, 200);
        assert.equal(canOk.data.data.status, 'cancelled');

        const canNotif = await Notification.findOne({
            orgId: orgAId,
            recipientId: coordAId,
            type: 'RESOURCE_FULFILLMENT_CANCELLED',
            entityId: fCanId,
        }).lean();
        assert.ok(canNotif);
        console.log('PASS 14: Cancellation preserves verified totals and transaction history');

        // --- 11 & 12. Concurrent verification race checks + shortage completion ---
        const fConcSame = await reqJson(
            `/api/incidents/${incA._id}/fulfillments`,
            'POST',
            { resourceType: 'water', quantity: 250, unit: 'litres' },
            tokenV1
        );
        const fConcSameId = fConcSame.data.data._id;

        // Same fulfillment verified concurrently -> 1 wins (200), 1 gets 409
        const [sameV1, sameV2] = await Promise.all([
            reqJson(`/api/incidents/${incA._id}/fulfillments/${fConcSameId}/verify`, 'PATCH', {}, tokenCoordA),
            reqJson(`/api/incidents/${incA._id}/fulfillments/${fConcSameId}/verify`, 'PATCH', {}, tokenCoordA),
        ]);
        assert.deepEqual([sameV1.status, sameV2.status].sort(), [200, 409]);

        // Two DIFFERENT fulfillments (f2 = 200L, fFinal = 250L) verified concurrently -> both succeed, total = 300 + 250 + 200 + 250 = 1000L
        const fFinalRes = await reqJson(
            `/api/incidents/${incA._id}/fulfillments`,
            'POST',
            { resourceType: 'water', quantity: 250, unit: 'litres' },
            tokenCoordA
        );
        const fFinalId = fFinalRes.data.data._id;

        const [diffV1, diffV2] = await Promise.all([
            reqJson(`/api/incidents/${incA._id}/fulfillments/${f2Id}/verify`, 'PATCH', {}, tokenCoordA),
            reqJson(`/api/incidents/${incA._id}/fulfillments/${fFinalId}/verify`, 'PATCH', {}, tokenCoordA),
        ]);
        assert.equal(diffV1.status, 200);
        assert.equal(diffV2.status, 200);

        const incFinalDetail = await reqJson(
            `/api/incidents/${incA._id}`,
            'GET',
            undefined,
            tokenCoordA
        );
        assert.equal(
            incFinalDetail.data.data.fulfillmentSummary.byResource.water.verifiedFulfilled,
            1000
        );
        assert.equal(
            incFinalDetail.data.data.fulfillmentSummary.byResource.water.remaining,
            0
        );
        assert.equal(incFinalDetail.data.data.pendingFulfillments.length, 0);

        // Complete assignments, then closing incident now succeeds because verified fulfillment covers 1000/1000!
        await Assignment.updateMany(
            { incidentId: incA._id },
            { $set: { status: 'completed', completedAt: new Date() } }
        );
        const closeRes = await reqJson(
            `/api/incidents/${incA._id}/status`,
            'PATCH',
            { status: 'closed', reason: 'Water requirement 100% verified' },
            tokenCoordA
        );
        assert.equal(closeRes.status, 200);
        assert.equal(closeRes.data.data.status, 'closed');
        console.log('PASS 11 & 12: Concurrent verification safety & shortage/closure recalculation');

        // --- 13. Notification failure does not undo successful fulfillment ---
        // Simulate by passing invalid/closed incident? No, test createResourceFulfillment while notification collection/queue fails:
        const incC = await Incident.create({
            orgId: orgAId,
            type: 'food_water',
            summary: 'Notification fault tolerance check',
            status: 'open',
        });
        const origInsert = Notification.create.bind(Notification);
        Notification.create = async () => {
            throw new Error('Simulated notification DB failure');
        };
        try {
            const resilient = await createResourceFulfillment({
                incidentId: incC._id.toString(),
                user: { _id: v1UserId, role: 'volunteer', orgIds: [orgAId] },
                payload: { resourceType: 'food', quantity: 50, unit: 'packets' },
            });
            assert.equal(resilient.status, 'pending');
            assert.equal(resilient.quantity, 50);
            assert.ok(await ResourceFulfillment.findById(resilient._id));
        } finally {
            Notification.create = origInsert;
        }
        console.log('PASS 13: Notification failure does not roll back fulfillment operation');

        console.log('\nALL RESOURCE FULFILLMENT TESTS PASSED');
    } finally {
        server.close();
        await ResourceFulfillment.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Notification.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Assignment.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Incident.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Volunteer.deleteMany({ phone: { $in: phones } });
        await VolunteerInvite.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await User.deleteMany({
            email: { $in: [coordAEmail, coordBEmail, volA1Email, volA2Email] },
        });
        await Organization.deleteMany({ slug: { $in: [orgSlugA, orgSlugB] } });
        await notificationQueue.close();
        await emergencyQueue.close();
        if (redisConnection.status !== 'end') await redisConnection.quit();
        await mongoose.disconnect();
    }
};

runTests().catch((err) => {
    console.error('RESOURCE FULFILLMENT TEST FAILED:', err);
    process.exit(1);
});
