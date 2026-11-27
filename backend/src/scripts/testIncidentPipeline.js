import dotenv from 'dotenv';
import path from 'path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const { default: Organization } = await import('../models/Organization.model.js');
const { default: Volunteer } = await import('../models/Volunteer.model.js');
const { default: Message } = await import('../models/Message.model.js');
const { default: Incident } = await import('../models/Incident.model.js');
const { default: emergencyQueue } = await import('../queues/emergency.queue.js');
const { createEmergencyWorker } = await import('../worker/emergency.worker.js');
const { default: redisConnection } = await import('../config/redis.config.js');
const { parseAndValidateEmergencyResponse } = await import(
    '../services/ai/emergencyExtractor.ai.js'
);
const { processEmergencyMessage } = await import(
    '../services/emergency/processEmergencyMessage.emergency.js'
);
const { calculateResourceGaps } = await import(
    '../services/incident/resourceGap.service.js'
);

const runTests = async () => {
    await mongoose.connect(
        process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/RD'
    );
    await Incident.syncIndexes();
    await Volunteer.syncIndexes();

    const tag = Date.now();
    const orgA = await Organization.create({
        name: `Test Org A ${tag}`,
        slug: `test-org-a-${tag}`,
        region: 'Noida',
        mapCenter: { type: 'Point', coordinates: [77.3643, 28.6211] },
    });
    const orgB = await Organization.create({
        name: `Test Org B ${tag}`,
        slug: `test-org-b-${tag}`,
        region: 'Noida',
        mapCenter: { type: 'Point', coordinates: [77.3643, 28.6211] },
    });

    await Volunteer.create([
        {
            name: 'Vol Boat',
            phone: `+9181${String(tag).slice(-8)}`,
            equipment: ['boat'],
            skills: ['water_rescue', 'boat_operation'],
            verifiedCapacity: { rescue: 4, boat: 1 },
            capacityVerifiedAt: new Date(),
            location: { type: 'Point', coordinates: [77.364, 28.621] },
            availability: 'available',
            orgId: orgA._id,
        },
        {
            name: 'Vol Rope',
            phone: `+9182${String(tag).slice(-8)}`,
            equipment: ['rope'],
            skills: ['search_and_rescue'],
            verifiedCapacity: { rescue: 2 },
            capacityVerifiedAt: new Date(),
            location: { type: 'Point', coordinates: [77.3645, 28.6215] },
            availability: 'available',
            orgId: orgA._id,
        },
    ]);

    const createdJobIds = [];
    let worker;

    const makeMockLocation = (coords, text = 'Sector 62, Noida') => async () => ({
        hasReliableCoordinates: Boolean(coords),
        coordinates: coords,
        latitude: coords ? coords[1] : null,
        longitude: coords ? coords[0] : null,
        locationText: text,
        locationConfidence: coords ? 'high' : 'none',
        locationSource: coords ? 'geocoder' : 'none',
        needsLocationReview: !coords,
        reason: coords ? null : 'No location mentioned',
    });

    try {
        // 1. First emergency report creates a new incident
        const m1 = await Message.create({
            orgId: orgA._id,
            sessionId: 'a'.repeat(64),
            rawText:
                '20 people trapped in flooded building in Sector 62, Noida. Need a boat urgently.',
            status: 'pending',
        });
        const p1 = await processEmergencyMessage(m1._id.toString(), {
            resolveIncidentLocation: makeMockLocation([77.3643, 28.6211]),
        });
        assert.equal(p1.status, 'processed');
        assert.equal(p1.triageOutcome, 'NEW_INCIDENT');
        assert.ok(p1.incidentId);
        const inc1 = await Incident.findById(p1.incidentId).lean();
        assert.equal(inc1.reportCount, 1);
        assert.equal(inc1.orgId.toString(), orgA._id.toString());
        console.log('PASS 1: First emergency report creates a new incident');

        // 2. Second report describing the same emergency updates existing incident
        const m2 = await Message.create({
            orgId: orgA._id,
            sessionId: 'b'.repeat(64),
            rawText:
                'Water rising in the flooded building at Sector 62, Noida, 20 people trapped on roof need boat rescue.',
            status: 'pending',
        });
        const p2 = await processEmergencyMessage(m2._id.toString(), {
            resolveIncidentLocation: makeMockLocation(
                [77.365, 28.6214],
                'Sector 62, Noida'
            ),
        });
        assert.equal(p2.status, 'processed');
        assert.equal(p2.triageOutcome, 'DUPLICATE');
        assert.equal(p2.incidentId.toString(), inc1._id.toString());
        const inc1AfterDup = await Incident.findById(inc1._id).lean();
        assert.equal(inc1AfterDup.reportCount, 2);
        assert.equal(inc1AfterDup.trappedCount.reported, 20); // No double counting!
        console.log('PASS 2: Duplicate emergency updates existing incident without double counting');

        // 3. Nearby unrelated emergency creates a separate incident
        const m3 = await Message.create({
            orgId: orgA._id,
            sessionId: 'c'.repeat(64),
            rawText:
                'My father is unconscious with chest pain near Sector 62 Metro, Noida. Needs ambulance immediately.',
            status: 'pending',
        });
        const p3 = await processEmergencyMessage(m3._id.toString(), {
            resolveIncidentLocation: makeMockLocation(
                [77.3648, 28.6212],
                'Sector 62 Metro, Noida'
            ),
        });
        assert.equal(p3.status, 'processed');
        assert.equal(p3.triageOutcome, 'NEW_INCIDENT');
        assert.notEqual(p3.incidentId.toString(), inc1._id.toString());
        console.log('PASS 3: Nearby unrelated emergency creates separate incident');

        // 4. Same emergency reported outside 600m radius (~900m) is not merged
        const m4 = await Message.create({
            orgId: orgA._id,
            sessionId: 'd'.repeat(64),
            rawText:
                'Flooded building in Sector 63, Noida, 4 people trapped need a boat.',
            status: 'pending',
        });
        const p4 = await processEmergencyMessage(m4._id.toString(), {
            resolveIncidentLocation: makeMockLocation(
                [77.3738, 28.6211],
                'Sector 63, Noida'
            ),
        });
        assert.equal(p4.status, 'processed');
        assert.equal(p4.triageOutcome, 'NEW_INCIDENT');
        assert.notEqual(p4.incidentId.toString(), inc1._id.toString());
        console.log('PASS 4: Report outside 600m radius is not automatically merged');

        // 5. Missing location goes to verification
        const m5 = await Message.create({
            orgId: orgA._id,
            sessionId: 'e'.repeat(64),
            rawText: 'Our village is flooded. Several families need food and water.',
            status: 'pending',
        });
        const p5 = await processEmergencyMessage(m5._id.toString(), {
            resolveIncidentLocation: makeMockLocation(null, ''),
        });
        assert.equal(p5.status, 'processed');
        assert.equal(p5.triageOutcome, 'NEEDS_LOCATION_REVIEW');
        const incMissingLoc = await Incident.findById(p5.incidentId).lean();
        assert.equal(incMissingLoc.needsLocationReview, true);
        assert.equal(incMissingLoc.reviewStatus, 'needs_location_review');
        assert.ok(!incMissingLoc.location?.coordinates?.length);
        console.log('PASS 5: Missing location goes to location verification without fake coords');

        // 6. AI returns invalid JSON -> rejected safely, status = failed, rawText preserved
        const m6Text = 'Fire on 3rd floor near Sector 18 market.';
        const m6 = await Message.create({
            orgId: orgA._id,
            sessionId: 'f'.repeat(64),
            rawText: m6Text,
            status: 'pending',
        });
        await assert.rejects(
            () =>
                processEmergencyMessage(m6._id.toString(), {
                    extractEmergencyInfo: async () =>
                        parseAndValidateEmergencyResponse('{not valid json'),
                }),
            /invalid JSON/i
        );
        const m6After = await Message.findById(m6._id).lean();
        assert.equal(m6After.status, 'failed');
        assert.equal(m6After.rawText, m6Text);
        assert.equal(m6After.incidentId, null);
        console.log('PASS 6: Invalid AI JSON fails safely and preserves original report');

        // 7. Simultaneous reports at same location -> serialized via lock, no duplicate incident
        const simCoords = [77.391, 28.5355]; // distinct area > 600m from above
        const m7a = await Message.create({
            orgId: orgA._id,
            sessionId: 'g'.repeat(64),
            rawText: 'Fire in warehouse at Sector 18 Noida, 3 trapped.',
            status: 'pending',
        });
        const m7b = await Message.create({
            orgId: orgA._id,
            sessionId: 'h'.repeat(64),
            rawText: 'Warehouse fire at Sector 18 Noida, 3 people stuck inside.',
            status: 'pending',
        });
        const fakeFireExtract = async () => ({
            situation: 'Warehouse fire with trapped people',
            category: 'fire',
            number_of_people: 3,
            trapped: 3,
            injuries: null,
            urgency: 'critical',
            urgent_needs: ['rescue'],
            location: {
                mentioned: 'Sector 18, Noida',
                is_specific: true,
                latitude: null,
                longitude: null,
                location_confidence: 'high',
            },
            additional_info: 'Warehouse Sector 18',
            summary: 'Warehouse fire in Sector 18 Noida with 3 trapped.',
            confidence: 0.95,
        });
        const [p7a, p7b] = await Promise.all([
            processEmergencyMessage(m7a._id.toString(), {
                extractEmergencyInfo: fakeFireExtract,
                resolveIncidentLocation: makeMockLocation(simCoords, 'Sector 18, Noida'),
            }),
            processEmergencyMessage(m7b._id.toString(), {
                extractEmergencyInfo: fakeFireExtract,
                resolveIncidentLocation: makeMockLocation(simCoords, 'Sector 18, Noida'),
            }),
        ]);
        const outcomes7 = [p7a.triageOutcome, p7b.triageOutcome].sort();
        assert.deepEqual(outcomes7, ['DUPLICATE', 'NEW_INCIDENT']);
        assert.equal(p7a.incidentId.toString(), p7b.incidentId.toString());
        const inc7 = await Incident.findById(p7a.incidentId).lean();
        assert.equal(inc7.reportCount, 2);
        console.log('PASS 7: Simultaneous submissions serialize cleanly into 1 incident (reportCount=2)');

        // 8. Duplicate BullMQ job retry does not create another incident
        const m8 = await Message.create({
            orgId: orgA._id,
            sessionId: 'i'.repeat(64),
            rawText: 'Landslide blocking road at Sector 50, Noida.',
            status: 'pending',
        });
        const fakeLandslideExtract = async () => ({
            situation: 'Landslide blocking road',
            category: 'landslide',
            number_of_people: null,
            trapped: null,
            injuries: null,
            urgency: 'high',
            urgent_needs: ['rescue'],
            location: {
                mentioned: 'Sector 50, Noida',
                is_specific: true,
                latitude: null,
                longitude: null,
                location_confidence: 'high',
            },
            additional_info: null,
            summary: 'Landslide blocking road in Sector 50, Noida.',
            confidence: 0.9,
        });
        let attempt = 0;
        worker = createEmergencyWorker(async (msgId) => {
            attempt++;
            if (attempt === 1) {
                // Force failure on attempt 1 after status becomes failed
                await Message.updateOne({ _id: msgId }, { $set: { status: 'failed' } });
                throw new Error('Transient worker failure');
            }
            return processEmergencyMessage(msgId, {
                extractEmergencyInfo: fakeLandslideExtract,
                resolveIncidentLocation: makeMockLocation([77.36, 28.57], 'Sector 50, Noida'),
            });
        });
        const retryJobId = `test-retry-${m8._id}`;
        createdJobIds.push(retryJobId);
        await emergencyQueue.add(
            'process-emergency',
            { messageId: m8._id.toString() },
            { jobId: retryJobId, attempts: 2, backoff: { type: 'fixed', delay: 200 } }
        );
        let m8Done;
        for (let i = 0; i < 40; i++) {
            m8Done = await Message.findById(m8._id).lean();
            if (m8Done?.status === 'processed') break;
            await new Promise((r) => setTimeout(r, 200));
        }
        assert.equal(m8Done.status, 'processed');
        // Re-running processor again is a complete idempotent no-op
        const m8Replay = await processEmergencyMessage(m8._id.toString(), {
            extractEmergencyInfo: fakeLandslideExtract,
            resolveIncidentLocation: makeMockLocation([77.36, 28.57], 'Sector 50, Noida'),
        });
        assert.equal(m8Replay.incidentId.toString(), m8Done.incidentId.toString());
        const inc8Count = await Incident.countDocuments({ orgId: orgA._id, reportIds: m8._id });
        assert.equal(inc8Count, 1);
        console.log('PASS 8: BullMQ retry and replay remain idempotent (1 incident)');

        // 9. Resource gap calculation works correctly (20 - 5 = 15, 15 - 6 = 9)
        const inc1RescueGap = inc1AfterDup.resourceShortages.find(
            (r) => r.resource === 'rescue'
        );
        assert.equal(inc1RescueGap.required, 20);
        assert.equal(inc1RescueGap.availableCapacity, 6); // boat(4) + rope(2)
        assert.equal(inc1RescueGap.shortage, 14);
        const { shortages: [gapCheck] } = calculateResourceGaps({
            requiredResources: [{ resource: 'rescue', quantity: 20, unit: 'people' }],
            rescuedCount: 5,
            availableResources: [{ resource: 'rescue', quantity: 6 }],
        });
        assert.equal(gapCheck.remaining, 15);
        assert.equal(gapCheck.shortage, 9);
        console.log('PASS 9: Resource gap calculation works accurately');

        // 10. Different organizations cannot match or access each other's incidents
        const m10 = await Message.create({
            orgId: orgB._id,
            sessionId: 'j'.repeat(64),
            rawText:
                '20 people trapped in flooded building in Sector 62, Noida. Need a boat urgently.',
            status: 'pending',
        });
        const p10 = await processEmergencyMessage(m10._id.toString(), {
            resolveIncidentLocation: makeMockLocation([77.3643, 28.6211]),
        });
        assert.equal(p10.triageOutcome, 'NEW_INCIDENT');
        assert.notEqual(p10.incidentId.toString(), inc1._id.toString());
        const inc10 = await Incident.findById(p10.incidentId).lean();
        assert.equal(inc10.orgId.toString(), orgB._id.toString());
        console.log('PASS 10: Cross-organization isolation enforced');

        console.log('\nALL 10 SCENARIOS PASSED SUCCESSFULLY');
    } finally {
        if (worker) await worker.close();
        for (const jId of createdJobIds) {
            const j = await emergencyQueue.getJob(jId);
            if (j) await j.remove();
        }
        await Message.deleteMany({ orgId: { $in: [orgA._id, orgB._id] } });
        await Incident.deleteMany({ orgId: { $in: [orgA._id, orgB._id] } });
        await Volunteer.deleteMany({ orgId: { $in: [orgA._id, orgB._id] } });
        await Organization.deleteMany({ _id: { $in: [orgA._id, orgB._id] } });
        await emergencyQueue.close();
        if (redisConnection.status !== 'end') await redisConnection.quit();
        await mongoose.disconnect();
    }
};

runTests().catch((err) => {
    console.error('TEST SUITE FAILED:', err);
    process.exit(1);
});
