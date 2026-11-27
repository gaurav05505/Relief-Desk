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
const { default: genToken } = await import('../utils/generateToken.util.js');
const { default: notificationQueue } = await import('../queues/notification.queue.js');
const { default: emergencyQueue } = await import('../queues/emergency.queue.js');
const { default: redisConnection } = await import('../config/redis.config.js');

const runTests = async () => {
    await mongoose.connect(
        process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/RD'
    );
    await Promise.all([
        Incident.syncIndexes(),
        Assignment.syncIndexes(),
        Volunteer.syncIndexes(),
        Message.syncIndexes(),
    ]);

    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    const tag = Date.now();
    const pw = 'Password123!';
    const coordAEmail = `inc_coord_a_${tag}@example.com`;
    const coordBEmail = `inc_coord_b_${tag}@example.com`;
    const multiCoordEmail = `inc_coord_multi_${tag}@example.com`;
    const volEmail = `inc_vol_${tag}@example.com`;
    const orgSlugA = `inc-org-a-${tag}`;
    const orgSlugB = `inc-org-b-${tag}`;
    const phones = [1, 2, 3].map((n) => `+914${n}${String(tag).slice(-8)}`);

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
        // 1. Setup Org A, Org B, coordinators, multi-org coordinator, and volunteers
        const regA = await reqJson('/api/auth/register', 'POST', {
            name: 'Coord A',
            email: coordAEmail,
            password: pw,
            organizationName: 'Inc Org A',
            organizationSlug: orgSlugA,
            region: 'Noida',
        });
        const tokenCoordA = regA.data.token;
        orgAId = regA.data.organization.id;

        const regB = await reqJson('/api/auth/register', 'POST', {
            name: 'Coord B',
            email: coordBEmail,
            password: pw,
            organizationName: 'Inc Org B',
            organizationSlug: orgSlugB,
            region: 'Mumbai',
        });
        const tokenCoordB = regB.data.token;
        orgBId = regB.data.organization.id;

        const multiUser = await User.create({
            name: 'Multi Org Coord',
            email: multiCoordEmail,
            passwordHash: await bcrypt.hash(pw, 10),
            role: 'coordinator',
            orgIds: [orgAId, orgBId],
        });
        const tokenMulti = genToken(multiUser);

        const invA = await reqJson(
            '/api/volunteers/invitations',
            'POST',
            { orgId: orgAId, maxUses: 5 },
            tokenCoordA
        );
        const regVol1 = await reqJson('/api/volunteers/register', 'POST', {
            name: 'Inc Vol 1',
            email: volEmail,
            password: pw,
            phone: phones[0],
            inviteToken: invA.data.data.inviteToken,
            equipment: ['boat'],
            location: { longitude: 77.364, latitude: 28.621 },
        });
        const tokenVol = regVol1.data.token;
        const vol1Id = regVol1.data.volunteer.id;

        await Volunteer.updateOne(
            { _id: vol1Id },
            {
                $set: {
                    availability: 'available',
                    skills: ['water_rescue', 'boat_operation'],
                    verifiedCapacity: { rescue: 4, boat: 1 },
                    capacityVerifiedAt: new Date(),
                },
            }
        );

        const vol2 = await Volunteer.create({
            name: 'Inc Vol 2',
            phone: phones[1],
            equipment: ['rope'],
            skills: ['search_and_rescue'],
            verifiedCapacity: { rescue: 2 },
            capacityVerifiedAt: new Date(),
            location: { type: 'Point', coordinates: [77.3645, 28.6215] },
            availability: 'available',
            orgId: orgAId,
        });

        // Create original AI message + incidents for Org A and Org B
        const msg1 = await Message.create({
            orgId: orgAId,
            sessionId: '1'.repeat(64),
            rawText: 'Water flooding Sector 62 market, 10 people trapped',
            status: 'processed',
            triageOutcome: 'NEW_INCIDENT',
            triageReason: 'Distinct flood emergency',
            extractedData: {
                situation: 'Flooding in Sector 62 market',
                category: 'flood',
                number_of_people: 10,
                trapped: 10,
                injuries: null,
                urgency: 'critical',
                urgent_needs: ['rescue', 'boat'],
                location: {
                    mentioned: 'Sector 62 market, Noida',
                    is_specific: true,
                    latitude: 28.6211,
                    longitude: 77.3643,
                    location_confidence: 'high',
                    source: 'geocoder',
                },
                summary: 'Sector 62 market flood with 10 trapped',
                confidence: 0.91,
            },
        });

        const incA1 = await Incident.create({
            orgId: orgAId,
            type: 'flood',
            urgency: 'critical',
            peopleCount: 10,
            affectedCount: { reported: 10, verified: null },
            trappedCount: { reported: 10, verified: null },
            injuredCount: { reported: 0, verified: null },
            description: 'Flooding in Sector 62 market',
            summary: 'Sector 62 market flood with 10 trapped',
            locationText: 'Sector 62 market, Noida',
            location: { type: 'Point', coordinates: [77.3643, 28.6211] },
            locationConfidence: 'high',
            locationSource: 'geocoder',
            reportIds: [msg1._id],
            reportCount: 1,
            confidenceLevel: 'high',
            requiredResources: [
                { resource: 'rescue', quantity: 10, unit: 'people', priority: 'critical', source: 'reported' },
            ],
            resourceShortages: [
                { resource: 'rescue', required: 10, fulfilled: 0, remaining: 10, availableCapacity: 6, shortage: 4, unit: 'people' },
            ],
            requiredSkills: ['water_rescue'],
            requiredEquipment: ['boat'],
            status: 'awaiting_volunteer',
            reviewStatus: 'pending_review',
        });
        await Message.updateOne({ _id: msg1._id }, { $set: { incidentId: incA1._id } });

        const incA2 = await Incident.create({
            orgId: orgAId,
            type: 'fire',
            urgency: 'medium',
            summary: 'Kitchen fire near Sector 18',
            description: 'Small fire in commercial kitchen',
            locationText: 'Sector 18, Noida',
            affectedCount: { reported: 2, verified: null },
            trappedCount: { reported: 0, verified: null },
            injuredCount: { reported: 0, verified: null },
            status: 'pending_review',
            reviewStatus: 'pending_review',
        });

        const incA3 = await Incident.create({
            orgId: orgAId,
            type: 'flood',
            urgency: 'high',
            summary: 'Possible duplicate Sector 62 waterlogging',
            description: 'Duplicate candidate near Sector 62',
            locationText: 'Sector 62 Block B, Noida',
            affectedCount: { reported: 8, verified: null },
            trappedCount: { reported: 5, verified: null },
            injuredCount: { reported: 0, verified: null },
            status: 'open',
            reviewStatus: 'possible_duplicate',
            duplicateCandidateId: incA1._id,
        });

        const incA4 = await Incident.create({
            orgId: orgAId,
            type: 'medical',
            urgency: 'low',
            summary: 'Clinic power outage Sector 50',
            locationText: 'Sector 50, Noida',
            affectedCount: { reported: 0, verified: null },
            trappedCount: { reported: 0, verified: null },
            injuredCount: { reported: 0, verified: null },
            status: 'open',
            reviewStatus: 'possible_duplicate',
            duplicateCandidateId: incA1._id,
        });

        const incB1 = await Incident.create({
            orgId: orgBId,
            type: 'cyclone',
            urgency: 'high',
            summary: 'Coastal shelter needed Mumbai',
            locationText: 'Colaba, Mumbai',
            status: 'open',
            reviewStatus: 'approved',
        });

        // Multi-volunteer assignments on incA1 (both active/completed)
        const asg1 = await Assignment.create({
            incidentId: incA1._id,
            volunteerId: vol1Id,
            orgId: orgAId,
            assignedBy: regA.data.user.id,
            status: 'accepted',
        });
        const asg2 = await Assignment.create({
            incidentId: incA1._id,
            volunteerId: vol2._id,
            orgId: orgAId,
            assignedBy: regA.data.user.id,
            status: 'completed',
            completedAt: new Date(),
        });

        // --- A. LISTING & DETAILS TESTS ---
        // Auth & RBAC checks
        assert.equal((await reqJson('/api/incidents', 'GET')).status, 401);
        assert.equal((await reqJson('/api/incidents', 'GET', undefined, tokenVol)).status, 403);
        assert.equal((await reqJson(`/api/incidents/${incA1._id}`, 'GET', undefined, tokenVol)).status, 403);

        // Org isolation
        const listA = await reqJson('/api/incidents', 'GET', undefined, tokenCoordA);
        assert.equal(listA.status, 200);
        assert.equal(listA.data.pagination.total, 4);
        assert.ok(listA.data.data.every((item) => item.orgId === orgAId));
        // Internal fields omitted
        assert.equal(listA.data.data[0].declinedVolunteerIds, undefined);
        assert.equal(listA.data.data[0].suggestedVolunteers, undefined);

        const listB = await reqJson('/api/incidents', 'GET', undefined, tokenCoordB);
        assert.equal(listB.status, 200);
        assert.equal(listB.data.pagination.total, 1);
        assert.equal(listB.data.data[0]._id, incB1._id.toString());

        const listMulti = await reqJson('/api/incidents', 'GET', undefined, tokenMulti);
        assert.equal(listMulti.status, 200);
        assert.equal(listMulti.data.pagination.total, 5);

        // Pagination & filters
        const paged = await reqJson('/api/incidents?page=2&limit=2', 'GET', undefined, tokenCoordA);
        assert.equal(paged.status, 200);
        assert.equal(paged.data.data.length, 2);
        assert.equal(paged.data.pagination.totalPages, 2);

        const filteredCat = await reqJson('/api/incidents?category=fire&status=pending_review', 'GET', undefined, tokenCoordA);
        assert.equal(filteredCat.status, 200);
        assert.equal(filteredCat.data.data.length, 1);
        assert.equal(filteredCat.data.data[0]._id, incA2._id.toString());

        const searchRes = await reqJson('/api/incidents?search=Sector%2018', 'GET', undefined, tokenCoordA);
        assert.equal(searchRes.status, 200);
        assert.equal(searchRes.data.data.length, 1);
        assert.equal(searchRes.data.data[0]._id, incA2._id.toString());

        // Urgency sorting (critical > high > medium > low)
        const sortUrgency = await reqJson('/api/incidents?sortBy=urgency&sortOrder=desc', 'GET', undefined, tokenCoordA);
        assert.equal(sortUrgency.status, 200);
        assert.deepEqual(
            sortUrgency.data.data.map((i) => i.urgency),
            ['critical', 'high', 'medium', 'low']
        );

        // Date range filter
        const nowIso = new Date(Date.now() + 60000).toISOString();
        const pastIso = new Date(Date.now() - 60000).toISOString();
        const dateRes = await reqJson(
            `/api/incidents?dateFrom=${encodeURIComponent(pastIso)}&dateTo=${encodeURIComponent(nowIso)}`,
            'GET',
            undefined,
            tokenCoordA
        );
        assert.equal(dateRes.status, 200);
        assert.equal(dateRes.data.pagination.total, 4);

        // Invalid filters & not found & cross-org detail
        assert.equal((await reqJson('/api/incidents?status=bogus', 'GET', undefined, tokenCoordA)).status, 400);
        assert.equal((await reqJson(`/api/incidents?orgId=${orgBId}`, 'GET', undefined, tokenCoordA)).status, 400);
        assert.equal(
            (await reqJson(`/api/incidents?dateFrom=${encodeURIComponent(nowIso)}&dateTo=${encodeURIComponent(pastIso)}`, 'GET', undefined, tokenCoordA)).status,
            400
        );
        assert.equal((await reqJson('/api/incidents/not-an-id', 'GET', undefined, tokenCoordA)).status, 400);
        assert.equal(
            (await reqJson(`/api/incidents/${new mongoose.Types.ObjectId()}`, 'GET', undefined, tokenCoordA)).status,
            404
        );
        assert.equal((await reqJson(`/api/incidents/${incB1._id}`, 'GET', undefined, tokenCoordA)).status, 403);

        // Details endpoint checks: null counts, AI extraction, multi-volunteer assignments
        const detailA1 = await reqJson(`/api/incidents/${incA1._id}`, 'GET', undefined, tokenCoordA);
        assert.equal(detailA1.status, 200);
        assert.equal(detailA1.data.data.affectedCount.verified, null);
        assert.equal(detailA1.data.data.trappedCount.verified, null);
        assert.equal(detailA1.data.data.injuredCount.verified, null);
        assert.equal(detailA1.data.data.aiExtraction.reports.length, 1);
        assert.equal(detailA1.data.data.aiExtraction.reports[0].extractedData.confidence, 0.91);
        assert.equal(detailA1.data.data.aiExtraction.reports[0].extractedData.injuries, null);
        assert.equal(detailA1.data.data.assignmentSummary.total, 2);
        assert.equal(detailA1.data.data.assignmentSummary.activeCount, 1);
        assert.equal(detailA1.data.data.assignments.length, 2);
        console.log('PASS A & B: Listing, filtering, sorting, org isolation, details & multi-assignments');

        // --- C. UPDATE INCIDENT TESTS ---
        // Reject protected field tampering
        assert.equal(
            (await reqJson(`/api/incidents/${incA1._id}`, 'PATCH', { orgId: orgBId }, tokenCoordA)).status,
            400
        );
        assert.equal(
            (await reqJson(`/api/incidents/${incA1._id}`, 'PATCH', { confidenceLevel: 'low' }, tokenCoordA)).status,
            400
        );
        assert.equal(
            (await reqJson(`/api/incidents/${incA1._id}`, 'PATCH', { assignedVolunteerId: vol1Id }, tokenCoordA)).status,
            400
        );
        assert.equal(
            (await reqJson(`/api/incidents/${incA1._id}`, 'PATCH', { fulfilledResources: [{ resource: 'rescue', quantity: 10 }] }, tokenCoordA)).status,
            400
        );
        // Invalid coordinate bounds
        assert.equal(
            (await reqJson(`/api/incidents/${incA1._id}`, 'PATCH', { location: { coordinates: [250, 28] } }, tokenCoordA)).status,
            400
        );
        // Volunteer & cross-org blocked
        assert.equal(
            (await reqJson(`/api/incidents/${incA1._id}`, 'PATCH', { urgency: 'low' }, tokenVol)).status,
            403
        );
        assert.equal(
            (await reqJson(`/api/incidents/${incA1._id}`, 'PATCH', { urgency: 'low' }, tokenCoordB)).status,
            403
        );

        // Valid coordinator update with verified counts & manual resources -> recalculates gaps & volunteer estimation
        const patchRes = await reqJson(
            `/api/incidents/${incA1._id}`,
            'PATCH',
            {
                title: 'Sector 62 market severe flood',
                description: 'Coordinator verified description',
                trappedCount: { verified: 12 },
                requiredSkills: ['swift_water_rescue'],
                requiredEquipment: ['life_jacket'],
                requiredResources: [{ resource: 'rescue', quantity: 12 }],
                location: { longitude: 77.3646, latitude: 28.6213 },
            },
            tokenCoordA
        );
        assert.equal(patchRes.status, 200);
        assert.equal(patchRes.data.data.summary, 'Sector 62 market severe flood');
        assert.equal(patchRes.data.data.trappedCount.verified, 12);
        assert.equal(patchRes.data.data.trappedCount.reported, 10); // reported preserved!
        assert.equal(patchRes.data.data.affectedCount.verified, null); // untouched unknown stays null!
        assert.ok(patchRes.data.data.requiredSkills.includes('swift_water_rescue'));
        assert.ok(patchRes.data.data.requiredEquipment.includes('life_jacket'));
        const rescueShortage = patchRes.data.data.resourceShortages.find((r) => r.resource === 'rescue');
        assert.equal(rescueShortage.required, 12);
        assert.equal(rescueShortage.availableCapacity, 6); // vol1(4) + vol2(2)
        assert.equal(rescueShortage.shortage, 6);
        assert.equal(patchRes.data.data.volunteerRequirement.estimatedAdditionalVolunteers, 2);

        // Adding manual water requirement recalculates shortages and marks insufficient_capacity_data when no volunteer has water capacity
        const patchWaterRes = await reqJson(
            `/api/incidents/${incA1._id}`,
            'PATCH',
            {
                requiredResources: [
                    { resource: 'rescue', quantity: 12 },
                    { resource: 'water', quantity: 24 },
                ],
            },
            tokenCoordA
        );
        assert.equal(patchWaterRes.status, 200);
        const waterShortage = patchWaterRes.data.data.resourceShortages.find((r) => r.resource === 'water');
        assert.equal(waterShortage.required, 24);
        assert.equal(patchWaterRes.data.data.volunteerRequirement.estimatedAdditionalVolunteers, null);
        assert.equal(patchWaterRes.data.data.volunteerRequirement.confidence, 'insufficient_capacity_data');

        // Verify original AI extraction on Message was NOT overwritten and no auto-assignment occurred
        const msg1AfterPatch = await Message.findById(msg1._id).lean();
        assert.equal(msg1AfterPatch.extractedData.summary, 'Sector 62 market flood with 10 trapped');
        assert.equal(msg1AfterPatch.extractedData.trapped, 10);
        const asgCountAfterPatch = await Assignment.countDocuments({ incidentId: incA1._id });
        assert.equal(asgCountAfterPatch, 2);
        console.log('PASS C: Update validation, protected fields, gap/estimation recalculation & AI preservation');

        // --- D. REVIEW INCIDENT TESTS ---
        // Missing rejection reason -> 400
        assert.equal(
            (await reqJson(`/api/incidents/${incA2._id}/review`, 'PATCH', { reviewStatus: 'rejected' }, tokenCoordA)).status,
            400
        );
        // Unauthorized review
        assert.equal(
            (await reqJson(`/api/incidents/${incA2._id}/review`, 'PATCH', { reviewStatus: 'approved' }, tokenVol)).status,
            403
        );
        assert.equal(
            (await reqJson(`/api/incidents/${incA2._id}/review`, 'PATCH', { reviewStatus: 'approved' }, tokenCoordB)).status,
            403
        );

        // Step 1: needs_more_info -> Step 2: approved -> verify history preserved
        const rev1 = await reqJson(
            `/api/incidents/${incA2._id}/review`,
            'PATCH',
            { reviewStatus: 'needs_more_info', reason: 'Need exact shop number' },
            tokenCoordA
        );
        assert.equal(rev1.status, 200);
        assert.equal(rev1.data.data.reviewStatus, 'needs_more_info');
        assert.equal(rev1.data.data.reviewHistory.length, 1);

        const rev2 = await reqJson(
            `/api/incidents/${incA2._id}/review`,
            'PATCH',
            { reviewStatus: 'approved', reason: 'Shop number confirmed' },
            tokenCoordA
        );
        assert.equal(rev2.status, 200);
        assert.equal(rev2.data.data.reviewStatus, 'approved');
        assert.equal(rev2.data.data.status, 'open');
        assert.equal(rev2.data.data.reviewHistory.length, 2);
        assert.equal(rev2.data.data.reviewedBy, regA.data.user.id);
        assert.ok(rev2.data.data.reviewedAt);

        // Reject an invalid incident -> preserved in DB (not deleted), status = rejected
        const incInvalid = await Incident.create({
            orgId: orgAId,
            type: 'other',
            summary: 'Prank call report',
            status: 'pending_review',
            reviewStatus: 'pending_review',
        });
        const revRej = await reqJson(
            `/api/incidents/${incInvalid._id}/review`,
            'PATCH',
            { reviewStatus: 'rejected', reason: 'Confirmed false alarm' },
            tokenCoordA
        );
        assert.equal(revRej.status, 200);
        assert.equal(revRej.data.data.reviewStatus, 'rejected');
        assert.equal(revRej.data.data.status, 'rejected');
        assert.equal(revRej.data.data.reviewReason, 'Confirmed false alarm');
        assert.ok(await Incident.findById(incInvalid._id));
        console.log('PASS D: Review operations, rejection reason enforcement & review history preservation');

        // --- E. DUPLICATE RESOLUTION TESTS ---
        // Self-reference -> 400
        assert.equal(
            (
                await reqJson(
                    `/api/incidents/${incA3._id}/duplicate-resolution`,
                    'PATCH',
                    { decision: 'confirm_duplicate', canonicalIncidentId: incA3._id },
                    tokenCoordA
                )
            ).status,
            400
        );
        // Cross-org prevention (even with multi-org coordinator!) -> 403
        assert.equal(
            (
                await reqJson(
                    `/api/incidents/${incA3._id}/duplicate-resolution`,
                    'PATCH',
                    { decision: 'confirm_duplicate', canonicalIncidentId: incB1._id },
                    tokenMulti
                )
            ).status,
            403
        );
        // Confirm duplicate incA3 -> canonical incA1
        const dupConfirm = await reqJson(
            `/api/incidents/${incA3._id}/duplicate-resolution`,
            'PATCH',
            {
                decision: 'confirm_duplicate',
                canonicalIncidentId: incA1._id,
                reason: 'Same Sector 62 flood',
            },
            tokenCoordA
        );
        assert.equal(dupConfirm.status, 200);
        assert.equal(dupConfirm.data.data.duplicateOf, incA1._id.toString());
        assert.equal(dupConfirm.data.data.duplicateResolution.status, 'confirmed_duplicate');
        assert.equal(dupConfirm.data.data.status, 'closed');
        // Affected counts NOT blindly summed on canonical!
        const canonicalAfter = await Incident.findById(incA1._id).lean();
        assert.equal(canonicalAfter.affectedCount.reported, 10);
        // Original report counts preserved on duplicate
        assert.equal(dupConfirm.data.data.affectedCount.reported, 8);

        // Repeated resolution attempt -> 409
        assert.equal(
            (
                await reqJson(
                    `/api/incidents/${incA3._id}/duplicate-resolution`,
                    'PATCH',
                    { decision: 'separate' },
                    tokenCoordA
                )
            ).status,
            409
        );

        // Circular reference prevention: trying to link canonical incA1 -> incA3 (its child) or linking incA4 -> incA3 (already a duplicate) -> 409
        assert.equal(
            (
                await reqJson(
                    `/api/incidents/${incA1._id}/duplicate-resolution`,
                    'PATCH',
                    { decision: 'confirm_duplicate', canonicalIncidentId: incA3._id },
                    tokenCoordA
                )
            ).status,
            409
        );
        assert.equal(
            (
                await reqJson(
                    `/api/incidents/${incA4._id}/duplicate-resolution`,
                    'PATCH',
                    { decision: 'confirm_duplicate', canonicalIncidentId: incA3._id },
                    tokenCoordA
                )
            ).status,
            409
        );

        // Separate incident decision on incA4
        const dupSep = await reqJson(
            `/api/incidents/${incA4._id}/duplicate-resolution`,
            'PATCH',
            { decision: 'separate', reason: 'Unrelated clinic power issue' },
            tokenCoordA
        );
        assert.equal(dupSep.status, 200);
        assert.equal(dupSep.data.data.duplicateResolution.status, 'marked_separate');
        assert.equal(dupSep.data.data.reviewStatus, 'approved');
        assert.equal(dupSep.data.data.duplicateOf, null);
        // Repeated separate attempt -> 409
        assert.equal(
            (
                await reqJson(
                    `/api/incidents/${incA4._id}/duplicate-resolution`,
                    'PATCH',
                    { decision: 'separate' },
                    tokenCoordA
                )
            ).status,
            409
        );
        console.log('PASS E: Duplicate resolution, self/cross-org/circular prevention & repeated guards');

        // --- F. STATUS LIFECYCLE TESTS ---
        // Unauthorized transition
        assert.equal(
            (await reqJson(`/api/incidents/${incA4._id}/status`, 'PATCH', { status: 'active' }, tokenVol)).status,
            403
        );
        assert.equal(
            (await reqJson(`/api/incidents/${incA4._id}/status`, 'PATCH', { status: 'active' }, tokenCoordB)).status,
            403
        );
        // Closing with unresolved assignments on incA1 -> 409
        assert.equal(
            (await reqJson(`/api/incidents/${incA1._id}/status`, 'PATCH', { status: 'closed' }, tokenCoordA)).status,
            409
        );

        // Cancel active assignment on incA1, then try closing with unfulfilled resources -> 409
        await Assignment.updateOne(
            { _id: asg1._id },
            { $set: { status: 'cancelled', cancelledAt: new Date() } }
        );
        assert.equal(
            (await reqJson(`/api/incidents/${incA1._id}/status`, 'PATCH', { status: 'closed' }, tokenCoordA)).status,
            409
        );

        // Transition incA4 (no required resources, no active assignments): open -> active -> resolved -> closed
        assert.equal(
            (await reqJson(`/api/incidents/${incA4._id}/status`, 'PATCH', { status: 'dispatched' }, tokenCoordA)).status,
            409
        ); // cannot dispatch without accepted/in_progress assignment

        const stActive = await reqJson(
            `/api/incidents/${incA4._id}/status`,
            'PATCH',
            { status: 'active', reason: 'Coordinator acknowledged' },
            tokenCoordA
        );
        assert.equal(stActive.status, 200);
        assert.equal(stActive.data.data.status, 'active');

        const stResolved = await reqJson(
            `/api/incidents/${incA4._id}/status`,
            'PATCH',
            { status: 'resolved', reason: 'Generator restored power' },
            tokenCoordA
        );
        assert.equal(stResolved.status, 200);
        assert.equal(stResolved.data.data.status, 'resolved');

        // Cannot arbitrarily reopen resolved -> open (409)
        assert.equal(
            (await reqJson(`/api/incidents/${incA4._id}/status`, 'PATCH', { status: 'open' }, tokenCoordA)).status,
            409
        );

        const stClosed = await reqJson(
            `/api/incidents/${incA4._id}/status`,
            'PATCH',
            { status: 'closed', reason: 'Verified complete' },
            tokenCoordA
        );
        assert.equal(stClosed.status, 200);
        assert.equal(stClosed.data.data.status, 'closed');
        assert.equal(stClosed.data.data.statusHistory.length, 3);
        assert.equal(stClosed.data.data.lastStatusChangedBy, regA.data.user.id);
        assert.equal(stClosed.data.data.lastStatusChangeReason, 'Verified complete');

        // Terminal-state restrictions (closed & rejected cannot reopen)
        assert.equal(
            (await reqJson(`/api/incidents/${incA4._id}/status`, 'PATCH', { status: 'open' }, tokenCoordA)).status,
            409
        );
        assert.equal(
            (await reqJson(`/api/incidents/${incInvalid._id}/status`, 'PATCH', { status: 'open' }, tokenCoordA)).status,
            409
        );
        console.log('PASS F: Status lifecycle transitions, assignment/resource closure guards & terminal restrictions');

        console.log('\nALL INCIDENT MANAGEMENT TESTS PASSED');
    } finally {
        server.close();
        await Assignment.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Message.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Incident.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await Volunteer.deleteMany({ phone: { $in: phones } });
        await VolunteerInvite.deleteMany({ orgId: { $in: [orgAId, orgBId].filter(Boolean) } });
        await User.deleteMany({
            email: { $in: [coordAEmail, coordBEmail, multiCoordEmail, volEmail] },
        });
        await Organization.deleteMany({ slug: { $in: [orgSlugA, orgSlugB] } });
        await notificationQueue.close();
        await emergencyQueue.close();
        if (redisConnection.status !== 'end') await redisConnection.quit();
        await mongoose.disconnect();
    }
};

runTests().catch((err) => {
    console.error('INCIDENT MANAGEMENT TEST FAILED:', err);
    process.exit(1);
});
