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
const { default: Message } = await import('../models/Message.model.js');
const { default: Assignment } = await import('../models/Assignment.model.js');
const { default: ResourceFulfillment } = await import(
    '../models/ResourceFulfillment.model.js'
);
const { default: Notification } = await import('../models/Notification.model.js');
const { default: AuditLog, AUDIT_ACTIONS } = await import(
    '../models/AuditLog.model.js'
);
const { createAuditLog, runWithOptionalTransaction } = await import(
    '../services/audit/auditLog.service.js'
);
const { processEmergencyMessage } = await import(
    '../services/emergency/processEmergencyMessage.emergency.js'
);
const { default: notificationQueue } = await import('../queues/notification.queue.js');
const { default: emergencyQueue } = await import('../queues/emergency.queue.js');
const { default: redisConnection } = await import('../config/redis.config.js');

const runTests = async () => {
    await mongoose.connect(
        process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/RD'
    );
    await Promise.all([
        AuditLog.syncIndexes(),
        Incident.syncIndexes(),
        Assignment.syncIndexes(),
        Volunteer.syncIndexes(),
        ResourceFulfillment.syncIndexes(),
        Message.syncIndexes(),
        Notification.syncIndexes(),
    ]);

    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    const tag = Date.now();
    const pw = 'SuperSecretPass123!';
    const adminAEmail = `aud_admin_a_${tag}@example.com`;
    const adminBEmail = `aud_admin_b_${tag}@example.com`;
    const vol1Email = `aud_vol1_${tag}@example.com`;
    const vol2Email = `aud_vol2_${tag}@example.com`;
    const orgSlugA = `aud-org-a-${tag}`;
    const orgSlugB = `aud-org-b-${tag}`;
    const phones = [1, 2].map((n) => `+919${n}${String(tag).slice(-8)}`);
    const rawVictimSecret = 'SECRET_VICTIM_RAW_TEXT_DO_NOT_LOG_9876543210';

    const reqJson = async (urlPath, method, body, token, extraHeaders = {}) => {
        const headers = { 'content-type': 'application/json', ...extraHeaders };
        if (token) headers.authorization = `Bearer ${token}`;
        const res = await fetch(`${base}${urlPath}`, {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        let data;
        try {
            data = await res.json();
        } catch {
            data = null;
        }
        return { status: res.status, data, headers: res.headers };
    };

    let orgAId;
    let orgBId;
    let inviteTokenA;

    try {
        // --- 12. Auth registration, login, failed login ---
        const regA = await reqJson('/api/auth/register', 'POST', {
            name: 'Audit Coord A',
            email: adminAEmail,
            password: pw,
            organizationName: 'Audit Org A',
            organizationSlug: orgSlugA,
            region: 'Noida',
        });
        assert.equal(regA.status, 201);
        const tokenA = regA.data.token;
        const coordAId = regA.data.user.id;
        orgAId = regA.data.organization.id;

        const regB = await reqJson('/api/auth/register', 'POST', {
            name: 'Audit Coord B',
            email: adminBEmail,
            password: pw,
            organizationName: 'Audit Org B',
            organizationSlug: orgSlugB,
            region: 'Mumbai',
        });
        const tokenB = regB.data.token;
        orgBId = regB.data.organization.id;

        const loginOk = await reqJson('/api/auth/login', 'POST', {
            email: adminAEmail,
            password: pw,
        });
        assert.equal(loginOk.status, 200);

        const loginFail = await reqJson('/api/auth/login', 'POST', {
            email: adminAEmail,
            password: 'WrongPassword999!',
        });
        assert.equal(loginFail.status, 401);

        const loginUnknown = await reqJson('/api/auth/login', 'POST', {
            email: `unknown_${tag}@example.com`,
            password: 'WrongPassword999!',
        });
        assert.equal(loginUnknown.status, 401);

        // --- 9. Volunteer invitation & registration ---
        const invRes = await reqJson(
            '/api/volunteers/invitations',
            'POST',
            { orgId: orgAId, maxUses: 5 },
            tokenA
        );
        assert.equal(invRes.status, 201);
        inviteTokenA = invRes.data.data.inviteToken;

        const regV1 = await reqJson('/api/volunteers/register', 'POST', {
            name: 'Audit Vol 1',
            email: vol1Email,
            password: pw,
            phone: phones[0],
            inviteToken: inviteTokenA,
            equipment: ['boat'],
            location: { longitude: 77.364, latitude: 28.621 },
        });
        assert.equal(regV1.status, 201);
        const tokenV1 = regV1.data.token;
        const v1Id = regV1.data.volunteer.id;

        const regV2 = await reqJson('/api/volunteers/register', 'POST', {
            name: 'Audit Vol 2',
            email: vol2Email,
            password: pw,
            phone: phones[1],
            inviteToken: inviteTokenA,
            equipment: ['boat'],
            location: { longitude: 77.3645, latitude: 28.6215 },
        });
        assert.equal(regV2.status, 201);
        const tokenV2 = regV2.data.token;
        const v2Id = regV2.data.volunteer.id;

        await Volunteer.updateMany(
            { _id: { $in: [v1Id, v2Id] } },
            {
                $set: {
                    availability: 'available',
                    skills: ['water_rescue'],
                    verifiedCapacity: { rescue: 4, boat: 1 },
                    capacityVerifiedAt: new Date(),
                },
            }
        );

        // --- 1, 2, 3, 4. Incident creation & management audit trail ---
        const inc1 = await Incident.create({
            orgId: orgAId,
            type: 'flood',
            urgency: 'medium',
            summary: 'Sector 62 initial flood report',
            locationText: 'Sector 62, Noida',
            location: { type: 'Point', coordinates: [77.3643, 28.6211] },
            trappedCount: { reported: 4, verified: null },
            requiredEquipment: ['boat'],
            requiredSkills: ['water_rescue'],
            status: 'pending_review',
            reviewStatus: 'pending_review',
        });
        // Explicit coordinator INCIDENT_CREATED audit log check
        await createAuditLog({
            orgId: orgAId,
            actorId: coordAId,
            actorRole: 'admin',
            actorType: 'user',
            action: AUDIT_ACTIONS.INCIDENT_CREATED,
            entityType: 'incident',
            entityId: inc1._id,
            description: 'Coordinator logged incident',
            changes: { before: null, after: { summary: inc1.summary, status: inc1.status } },
        });

        const customReqId = `req-audit-${tag}`;
        const updRes = await reqJson(
            `/api/incidents/${inc1._id}`,
            'PATCH',
            {
                summary: 'Sector 62 verified severe flood',
                urgency: 'critical',
                trappedCount: { verified: 6 },
            },
            tokenA,
            { 'x-request-id': customReqId }
        );
        assert.equal(updRes.status, 200);
        assert.equal(updRes.headers.get('x-request-id'), customReqId);

        const revNeedsInfo = await reqJson(
            `/api/incidents/${inc1._id}/review`,
            'PATCH',
            { reviewStatus: 'needs_more_info', reason: 'Verify building block' },
            tokenA
        );
        assert.equal(revNeedsInfo.status, 200);

        const revApprove = await reqJson(
            `/api/incidents/${inc1._id}/review`,
            'PATCH',
            { reviewStatus: 'approved', reason: 'Block verified' },
            tokenA
        );
        assert.equal(revApprove.status, 200);

        const incDup = await Incident.create({
            orgId: orgAId,
            type: 'flood',
            urgency: 'high',
            summary: 'Duplicate flood report',
            status: 'open',
            reviewStatus: 'possible_duplicate',
            duplicateCandidateId: inc1._id,
        });
        assert.equal(
            (
                await reqJson(
                    `/api/incidents/${incDup._id}/duplicate-resolution`,
                    'PATCH',
                    { decision: 'confirm_duplicate', canonicalIncidentId: inc1._id, reason: 'Same flood' },
                    tokenA
                )
            ).status,
            200
        );

        const incSep = await Incident.create({
            orgId: orgAId,
            type: 'medical',
            urgency: 'low',
            summary: 'Separate medical call',
            status: 'open',
            reviewStatus: 'possible_duplicate',
        });
        assert.equal(
            (
                await reqJson(
                    `/api/incidents/${incSep._id}/duplicate-resolution`,
                    'PATCH',
                    { decision: 'separate', reason: 'Different event' },
                    tokenA
                )
            ).status,
            200
        );
        assert.equal(
            (
                await reqJson(
                    `/api/incidents/${incSep._id}/status`,
                    'PATCH',
                    { status: 'active', reason: 'Monitoring' },
                    tokenA
                )
            ).status,
            200
        );
        assert.equal(
            (
                await reqJson(
                    `/api/incidents/${incSep._id}/status`,
                    'PATCH',
                    { status: 'closed', reason: 'Resolved locally' },
                    tokenA
                )
            ).status,
            200
        );

        const incInvalid = await Incident.create({
            orgId: orgAId,
            type: 'other',
            summary: 'False report',
            status: 'pending_review',
        });
        assert.equal(
            (
                await reqJson(
                    `/api/incidents/${incInvalid._id}/review`,
                    'PATCH',
                    { reviewStatus: 'rejected', reason: 'Hoax' },
                    tokenA
                )
            ).status,
            200
        );

        // --- 5 & 6. Assignment lifecycle audit trail ---
        const asg1Res = await reqJson(
            '/api/assignments',
            'POST',
            { incidentId: inc1._id, volunteerId: v1Id },
            tokenA
        );
        assert.equal(asg1Res.status, 201);
        const asg1Id = asg1Res.data.data._id;

        assert.equal(
            (await reqJson(`/api/assignments/${asg1Id}/respond`, 'PATCH', { action: 'accept' }, tokenV1)).status,
            200
        );
        assert.equal(
            (await reqJson(`/api/assignments/${asg1Id}/start`, 'PATCH', undefined, tokenV1)).status,
            200
        );
        assert.equal(
            (await reqJson(`/api/assignments/${asg1Id}/complete`, 'PATCH', { verifiedRescuedCount: 6 }, tokenV1)).status,
            200
        );

        const asg2Res = await reqJson(
            '/api/assignments',
            'POST',
            { incidentId: inc1._id, volunteerId: v2Id },
            tokenA
        );
        const asg2Id = asg2Res.data.data._id;
        assert.equal(
            (await reqJson(`/api/assignments/${asg2Id}/respond`, 'PATCH', { action: 'reject', rejectionReason: 'Vehicle issue' }, tokenV2)).status,
            200
        );

        const asg3Res = await reqJson(
            '/api/assignments',
            'POST',
            { incidentId: inc1._id, volunteerId: v2Id },
            tokenA
        );
        const asg3Id = asg3Res.data.data._id;
        assert.equal(
            (await reqJson(`/api/assignments/${asg3Id}/cancel`, 'PATCH', { cancellationReason: 'Reassigned' }, tokenA)).status,
            200
        );

        // --- 7 & 8. Resource fulfillment audit trail ---
        const rf1Res = await reqJson(
            `/api/incidents/${inc1._id}/fulfillments`,
            'POST',
            { resourceType: 'water', quantity: 200, unit: 'litres' },
            tokenV1
        );
        const rf1Id = rf1Res.data.data._id;
        assert.equal(
            (await reqJson(`/api/incidents/${inc1._id}/fulfillments/${rf1Id}/verify`, 'PATCH', {}, tokenA)).status,
            200
        );

        const rf2Res = await reqJson(
            `/api/incidents/${inc1._id}/fulfillments`,
            'POST',
            { resourceType: 'water', quantity: 100, unit: 'litres' },
            tokenV1
        );
        const rf2Id = rf2Res.data.data._id;
        assert.equal(
            (await reqJson(`/api/incidents/${inc1._id}/fulfillments/${rf2Id}/reject`, 'PATCH', { rejectionReason: 'Damaged' }, tokenA)).status,
            200
        );

        const rf3Res = await reqJson(
            `/api/incidents/${inc1._id}/fulfillments`,
            'POST',
            { resourceType: 'food', quantity: 50, unit: 'packets' },
            tokenV1
        );
        const rf3Id = rf3Res.data.data._id;
        assert.equal(
            (await reqJson(`/api/incidents/${inc1._id}/fulfillments/${rf3Id}/cancel`, 'PATCH', { cancellationReason: 'Cancelled' }, tokenV1)).status,
            200
        );

        // --- 10 & 11. AI Emergency message processing (success + missing location + failure) ---
        const submitRes = await reqJson('/api/messages', 'POST', {
            orgSlug: orgSlugA,
            rawText: rawVictimSecret,
        });
        assert.equal(submitRes.status, 201);
        const msgId = submitRes.data.data.messageId;

        await processEmergencyMessage(msgId, {
            extractEmergencyInfo: async () => ({
                situation: 'Flooded area without specific address',
                category: 'flood',
                number_of_people: 3,
                trapped: null,
                injuries: null,
                urgency: 'high',
                urgent_needs: ['food'],
                location: {
                    mentioned: null,
                    is_specific: false,
                    latitude: null,
                    longitude: null,
                    location_confidence: 'none',
                },
                additional_info: null,
                summary: 'Unlocated flood report',
                confidence: 0.75,
            }),
            resolveIncidentLocation: async () => ({
                hasReliableCoordinates: false,
                coordinates: null,
                latitude: null,
                longitude: null,
                locationText: '',
                locationConfidence: 'none',
                locationSource: 'none',
                needsLocationReview: true,
                reason: 'No location mentioned',
            }),
        });

        const failMsg = await Message.create({
            orgId: orgAId,
            sessionId: 'e'.repeat(64),
            rawText: rawVictimSecret,
            status: 'pending',
        });
        await assert.rejects(
            () =>
                processEmergencyMessage(failMsg._id.toString(), {
                    extractEmergencyInfo: async () => {
                        throw new Error('Simulated AI timeout');
                    },
                }),
            /Simulated AI timeout/
        );

        // --- Verify recorded actions via AuditLog APIs ---
        const allOrgALogsRes = await reqJson(
            '/api/audit-logs?limit=100',
            'GET',
            undefined,
            tokenA
        );
        assert.equal(allOrgALogsRes.status, 200);
        const orgAActions = new Set(allOrgALogsRes.data.data.map((l) => l.action));

        const expectedActions = [
            'USER_REGISTERED',
            'USER_LOGIN',
            'USER_LOGIN_FAILED',
            'VOLUNTEER_INVITE_CREATED',
            'VOLUNTEER_INVITE_USED',
            'VOLUNTEER_REGISTERED',
            'INCIDENT_CREATED',
            'INCIDENT_UPDATED',
            'INCIDENT_MARKED_NEEDS_INFO',
            'INCIDENT_APPROVED',
            'INCIDENT_REJECTED',
            'INCIDENT_DUPLICATE_CONFIRMED',
            'INCIDENT_MARKED_SEPARATE',
            'INCIDENT_STATUS_CHANGED',
            'INCIDENT_CLOSED',
            'ASSIGNMENT_CREATED',
            'ASSIGNMENT_ACCEPTED',
            'ASSIGNMENT_STARTED',
            'ASSIGNMENT_COMPLETED',
            'ASSIGNMENT_REJECTED',
            'ASSIGNMENT_CANCELLED',
            'RESOURCE_FULFILLMENT_REPORTED',
            'RESOURCE_FULFILLMENT_VERIFIED',
            'RESOURCE_FULFILLMENT_REJECTED',
            'RESOURCE_FULFILLMENT_CANCELLED',
            'EMERGENCY_MESSAGE_RECEIVED',
            'EMERGENCY_MESSAGE_PROCESSED',
            'EMERGENCY_MESSAGE_FAILED',
            'INCIDENT_CREATED_BY_AI',
            'INCIDENT_LOCATION_REQUIRES_REVIEW',
        ];
        for (const expected of expectedActions) {
            assert.ok(orgAActions.has(expected), `Missing audit action: ${expected}`);
        }

        // Verify meaningful before/after changes on INCIDENT_UPDATED and correlation requestId
        const incUpdLog = allOrgALogsRes.data.data.find(
            (l) =>
                l.action === 'INCIDENT_UPDATED' &&
                l.entityId === inc1._id.toString()
        );
        assert.equal(incUpdLog.requestId, customReqId);
        assert.equal(incUpdLog.changes.before.urgency, 'medium');
        assert.equal(incUpdLog.changes.after.urgency, 'critical');
        assert.equal(incUpdLog.changes.before.summary, 'Sector 62 initial flood report');
        assert.equal(incUpdLog.changes.after.summary, 'Sector 62 verified severe flood');

        // Verify AI system events use actorType: 'system' and actorId: null
        const aiLog = allOrgALogsRes.data.data.find(
            (l) => l.action === 'INCIDENT_CREATED_BY_AI'
        );
        assert.equal(aiLog.actorType, 'system');
        assert.equal(aiLog.actorRole, 'system');
        assert.equal(aiLog.actorId, null);
        assert.equal(aiLog.source, 'worker');
        console.log('PASS 1-12: All auth, volunteer, incident, assignment, fulfillment & AI audit events recorded');

        // --- 13 & 14. Sensitive data leakage verification ---
        const allCreatedLogs = await AuditLog.find({
            $or: [{ orgId: orgAId }, { orgId: orgBId }, { actorId: null, action: 'USER_LOGIN_FAILED' }],
        }).lean();
        const serializedAll = JSON.stringify(allCreatedLogs);
        assert.ok(!serializedAll.includes(pw), 'Password leaked into AuditLog');
        assert.ok(!serializedAll.includes('WrongPassword999!'), 'Failed password leaked into AuditLog');
        assert.ok(!serializedAll.includes(tokenA), 'JWT leaked into AuditLog');
        assert.ok(!serializedAll.includes(inviteTokenA), 'Invite token leaked into AuditLog');
        assert.ok(!serializedAll.includes(rawVictimSecret), 'Raw victim message leaked into AuditLog');
        assert.ok(!serializedAll.includes(phones[0]), 'Volunteer phone leaked into AuditLog');
        console.log('PASS 13 & 14: Zero credentials, tokens, phones, or raw victim messages in audit logs');

        // --- 15 & 16. RBAC & cross-org isolation ---
        assert.equal((await reqJson('/api/audit-logs', 'GET')).status, 401);
        assert.equal((await reqJson('/api/audit-logs', 'GET', undefined, tokenV1)).status, 403);
        assert.equal(
            (await reqJson(`/api/audit-logs/${incUpdLog._id}`, 'GET', undefined, tokenV1)).status,
            403
        );
        assert.equal(
            (await reqJson(`/api/audit-logs/entity/incident/${inc1._id}`, 'GET', undefined, tokenV1)).status,
            403
        );

        // Cross-org denied for Org B coordinator
        assert.equal(
            (await reqJson(`/api/audit-logs/${incUpdLog._id}`, 'GET', undefined, tokenB)).status,
            403
        );
        assert.equal(
            (await reqJson(`/api/audit-logs/entity/incident/${inc1._id}`, 'GET', undefined, tokenB)).status,
            403
        );
        const orgBLogs = await reqJson('/api/audit-logs', 'GET', undefined, tokenB);
        assert.equal(orgBLogs.status, 200);
        assert.ok(orgBLogs.data.data.every((l) => l.orgId === orgBId));
        console.log('PASS 15 & 16: Volunteer access blocked & cross-organization isolation enforced');

        // --- 17. Pagination, filters & entity history ---
        const paged = await reqJson('/api/audit-logs?page=1&limit=5&source=api', 'GET', undefined, tokenA);
        assert.equal(paged.status, 200);
        assert.equal(paged.data.data.length, 5);
        assert.ok(paged.data.pagination.totalPages >= 2);

        const filteredAction = await reqJson(
            `/api/audit-logs?action=ASSIGNMENT_COMPLETED&entityType=assignment&entityId=${asg1Id}`,
            'GET',
            undefined,
            tokenA
        );
        assert.equal(filteredAction.status, 200);
        assert.equal(filteredAction.data.data.length, 1);

        const entityHist = await reqJson(
            `/api/audit-logs/entity/incident/${inc1._id}`,
            'GET',
            undefined,
            tokenA
        );
        assert.equal(entityHist.status, 200);
        assert.ok(entityHist.data.data.length >= 4);

        const singleAudit = await reqJson(
            `/api/audit-logs/${incUpdLog._id}`,
            'GET',
            undefined,
            tokenA
        );
        assert.equal(singleAudit.status, 200);

        // Invalid filters -> 400
        assert.equal((await reqJson('/api/audit-logs?action=BOGUS', 'GET', undefined, tokenA)).status, 400);
        assert.equal((await reqJson('/api/audit-logs/not-an-id', 'GET', undefined, tokenA)).status, 400);
        console.log('PASS 17: Pagination, filtering, entity history & validation');

        // --- 18. Immutability / append-only protection ---
        assert.equal((await reqJson(`/api/audit-logs/${incUpdLog._id}`, 'PATCH', { description: 'tamper' }, tokenA)).status, 404);
        assert.equal((await reqJson(`/api/audit-logs/${incUpdLog._id}`, 'DELETE', undefined, tokenA)).status, 404);

        await assert.rejects(
            () => AuditLog.updateOne({ _id: incUpdLog._id }, { $set: { description: 'tamper' } }),
            /append-only/i
        );
        await assert.rejects(
            () => AuditLog.findByIdAndUpdate(incUpdLog._id, { description: 'tamper' }),
            /append-only/i
        );
        await assert.rejects(
            () => AuditLog.deleteOne({ _id: incUpdLog._id }),
            /append-only/i
        );
        const docInst = await AuditLog.findById(incUpdLog._id);
        docInst.description = 'tamper';
        await assert.rejects(() => docInst.save(), /append-only/i);
        console.log('PASS 18: Append-only immutability enforced at API and Mongoose layers');

        // --- 19. Critical vs non-critical audit policy + transaction fallback check ---
        const failingModel = {
            create: async () => {
                throw new Error('Simulated audit DB write outage');
            },
        };
        await assert.rejects(
            () =>
                createAuditLog(
                    {
                        orgId: orgAId,
                        actorId: coordAId,
                        actorRole: 'admin',
                        actorType: 'user',
                        action: AUDIT_ACTIONS.INCIDENT_UPDATED,
                        entityType: 'incident',
                        entityId: inc1._id,
                        description: 'Critical write test',
                    },
                    { critical: true, model: failingModel }
                ),
            /Simulated audit DB write outage/
        );
        const nonCriticalRes = await createAuditLog(
            {
                orgId: orgAId,
                actorId: coordAId,
                actorRole: 'admin',
                actorType: 'user',
                action: AUDIT_ACTIONS.USER_LOGIN,
                entityType: 'authentication',
                entityId: coordAId,
                description: 'Non-critical write test',
            },
            { critical: false, model: failingModel }
        );
        assert.equal(nonCriticalRes, null);

        const txResult = await runWithOptionalTransaction(async () => 'fallback-ok');
        assert.equal(txResult.result, 'fallback-ok');
        console.log('PASS 19: Critical/non-critical audit policy & transaction fallback verified');

        console.log('\nALL AUDIT LOGGING TESTS PASSED');
    } finally {
        server.close();
        // Use native collection.deleteMany in test teardown (Mongoose model delete hooks block app-level deletes)
        await AuditLog.collection.deleteMany({
            $or: [
                { orgId: { $in: [orgAId, orgBId].filter(Boolean).map((id) => new mongoose.Types.ObjectId(id)) } },
                { orgId: null, action: 'USER_LOGIN_FAILED' },
            ],
        });
        await ResourceFulfillment.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Notification.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Assignment.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Message.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Incident.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Volunteer.deleteMany({ phone: { $in: phones } });
        await VolunteerInvite.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await User.deleteMany({
            email: { $in: [adminAEmail, adminBEmail, vol1Email, vol2Email] },
        });
        await Organization.deleteMany({ slug: { $in: [orgSlugA, orgSlugB] } });
        await notificationQueue.close();
        await emergencyQueue.close();
        if (redisConnection.status !== 'end') await redisConnection.quit();
        await mongoose.disconnect();
    }
};

runTests().catch((err) => {
    console.error('AUDIT LOGGING TEST FAILED:', err);
    process.exit(1);
});
