import dotenv from 'dotenv';
import path from 'path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const { default: Organization } = await import('../models/Organization.model.js');
const { default: Volunteer } = await import('../models/Volunteer.model.js');
const { default: Incident } = await import('../models/Incident.model.js');
const {
    estimateVolunteerRequirements,
    recalculateIncidentVolunteerRequirements,
} = await import('../services/incident/volunteerEstimation.service.js');

const runTests = async () => {
    await mongoose.connect(
        process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/RD'
    );
    await Volunteer.syncIndexes();
    await Incident.syncIndexes();

    const tag = Date.now();
    const orgA = await Organization.create({
        name: `Est Org A ${tag}`,
        slug: `est-org-a-${tag}`,
        region: 'Noida',
        mapCenter: { type: 'Point', coordinates: [77.3643, 28.6211] },
    });
    const orgB = await Organization.create({
        name: `Est Org B ${tag}`,
        slug: `est-org-b-${tag}`,
        region: 'Noida',
        mapCenter: { type: 'Point', coordinates: [77.3643, 28.6211] },
    });

    try {
        // 1. No volunteers available
        const s1 = estimateVolunteerRequirements({
            incident: {
                _id: new mongoose.Types.ObjectId(),
                orgId: orgA._id,
                urgency: 'critical',
                trappedCount: { reported: 15, verified: 15 },
                rescuedCount: 8,
                status: 'open',
            },
            urgentNeeds: ['boat'],
            availableVolunteers: [],
        });
        assert.equal(s1.requirements.rescue.required, 15);
        assert.equal(s1.requirements.rescue.fulfilled, 8);
        assert.equal(s1.requirements.rescue.shortage, 7);
        assert.equal(s1.volunteerRequirement.estimatedAdditionalVolunteers, null);
        assert.equal(s1.volunteerRequirement.confidence, 'no_volunteers_available');
        assert.deepEqual(s1.suggestedVolunteers, []);
        assert.equal(s1.status, 'awaiting_volunteer');
        console.log('PASS 1: No volunteers available');

        // 2. Enough volunteer capacity (shortage 0, additional 0, never auto-assign)
        const vCap4 = {
            _id: new mongoose.Types.ObjectId(),
            orgId: orgA._id,
            availability: 'available',
            equipment: ['boat'],
            skills: ['water_rescue', 'boat_operation'],
            verifiedCapacity: { rescue: 4, boat: 1 },
            activeAssignmentId: null,
            distanceMeters: 400,
        };
        const vCap5 = {
            _id: new mongoose.Types.ObjectId(),
            orgId: orgA._id,
            availability: 'available',
            equipment: ['raft'],
            skills: ['water_rescue'],
            verifiedCapacity: { rescue: 5, boat: 1 },
            activeAssignmentId: null,
            distanceMeters: 600,
        };
        const s2 = estimateVolunteerRequirements({
            incident: {
                _id: new mongoose.Types.ObjectId(),
                orgId: orgA._id,
                urgency: 'critical',
                trappedCount: { reported: 15, verified: 15 },
                rescuedCount: 8,
                status: 'open',
            },
            urgentNeeds: ['rescue'],
            availableVolunteers: [vCap4, vCap5],
        });
        assert.equal(s2.requirements.rescue.remaining, 7);
        assert.equal(s2.requirements.rescue.availableCapacity, 9);
        assert.equal(s2.requirements.rescue.shortage, 0);
        assert.equal(s2.volunteerRequirement.estimatedAdditionalVolunteers, 0);
        assert.equal(s2.volunteerRequirement.confidence, 'high');
        assert.equal(s2.suggestedVolunteers.length, 2);
        console.log('PASS 2: Enough verified volunteer capacity');

        // 3. Insufficient verified capacity -> estimates additional volunteers (not resource shortage!)
        const vCap2 = {
            _id: new mongoose.Types.ObjectId(),
            orgId: orgA._id,
            availability: 'available',
            equipment: ['rope'],
            skills: ['search_and_rescue'],
            verifiedCapacity: { rescue: 2 },
            activeAssignmentId: null,
            distanceMeters: 300,
        };
        const s3 = estimateVolunteerRequirements({
            incident: {
                _id: new mongoose.Types.ObjectId(),
                orgId: orgA._id,
                urgency: 'critical',
                trappedCount: { reported: 15, verified: 15 },
                rescuedCount: 3, // remaining = 12
                status: 'open',
            },
            urgentNeeds: ['rescue'],
            availableVolunteers: [vCap4, vCap2], // available = 6, shortage = 6, avg = 3 -> 2 vols needed
        });
        assert.equal(s3.requirements.rescue.remaining, 12);
        assert.equal(s3.requirements.rescue.availableCapacity, 6);
        assert.equal(s3.requirements.rescue.shortage, 6);
        assert.equal(s3.volunteerRequirement.estimatedAdditionalVolunteers, 2);
        assert.equal(s3.volunteerRequirement.confidence, 'high');
        console.log('PASS 3: Insufficient verified capacity estimates additional volunteers cleanly');

        // 4. Volunteers with different equipment & skills rank accurately
        const vBasic = {
            _id: new mongoose.Types.ObjectId(),
            orgId: orgA._id,
            availability: 'available',
            equipment: ['supplies'],
            skills: ['distribution'],
            verifiedCapacity: { rescue: 4, food: 5 },
            activeAssignmentId: null,
            distanceMeters: 200,
        };
        const s4 = estimateVolunteerRequirements({
            incident: {
                _id: new mongoose.Types.ObjectId(),
                orgId: orgA._id,
                urgency: 'critical',
                trappedCount: { reported: 10, verified: 10 },
                status: 'open',
            },
            urgentNeeds: ['boat'],
            availableVolunteers: [vBasic, vCap4],
        });
        assert.equal(
            s4.suggestedVolunteers[0].volunteerId.toString(),
            vCap4._id.toString()
        );
        assert.ok(s4.suggestedVolunteers[0].matchedEquipment.includes('boat'));
        assert.ok(s4.suggestedVolunteers[0].matchedSkills.includes('water_rescue'));
        console.log('PASS 4: Volunteers with matching equipment & skills rank first');

        // 5. Volunteers with unknown capacity -> null estimate & insufficient_capacity_data
        const vUnknown = {
            _id: new mongoose.Types.ObjectId(),
            orgId: orgA._id,
            availability: 'available',
            equipment: ['boat'],
            skills: ['water_rescue'],
            verifiedCapacity: null,
            activeAssignmentId: null,
            distanceMeters: 200,
        };
        const s5 = estimateVolunteerRequirements({
            incident: {
                _id: new mongoose.Types.ObjectId(),
                orgId: orgA._id,
                urgency: 'critical',
                trappedCount: { reported: 15, verified: 15 },
                rescuedCount: 8,
                status: 'open',
            },
            urgentNeeds: ['boat'],
            availableVolunteers: [vUnknown],
        });
        assert.equal(s5.requirements.rescue.shortage, 7);
        assert.equal(s5.volunteerRequirement.estimatedAdditionalVolunteers, null);
        assert.equal(s5.volunteerRequirement.confidence, 'insufficient_capacity_data');
        assert.equal(s5.suggestedVolunteers[0].capacity, null);
        assert.equal(s5.suggestedVolunteers[0].capacityStatus, 'unknown');
        console.log('PASS 5: Unknown capacity does not invent numbers');

        // 6 & 7. Busy, offline, and already assigned volunteers are excluded
        const vBusy = { ...vCap4, _id: new mongoose.Types.ObjectId(), availability: 'busy' };
        const vOffline = { ...vCap4, _id: new mongoose.Types.ObjectId(), availability: 'offline' };
        const vAssigned = {
            ...vCap4,
            _id: new mongoose.Types.ObjectId(),
            availability: 'available',
            activeAssignmentId: new mongoose.Types.ObjectId(),
        };
        const s67 = estimateVolunteerRequirements({
            incident: {
                _id: new mongoose.Types.ObjectId(),
                orgId: orgA._id,
                urgency: 'high',
                trappedCount: { reported: 10, verified: 10 },
                status: 'open',
            },
            urgentNeeds: ['rescue'],
            availableVolunteers: [vBusy, vOffline, vAssigned],
        });
        assert.equal(s67.requirements.rescue.availableCapacity, 0);
        assert.equal(s67.suggestedVolunteers.length, 0);
        assert.equal(s67.volunteerRequirement.confidence, 'no_volunteers_available');
        console.log('PASS 6 & 7: Busy, offline, and assigned volunteers excluded');

        // 8. Multiple resource requirements
        const vMedic = {
            _id: new mongoose.Types.ObjectId(),
            orgId: orgA._id,
            availability: 'available',
            equipment: ['first_aid'],
            skills: ['first_aid', 'triage'],
            verifiedCapacity: { medical: 3, water: 10 },
            activeAssignmentId: null,
        };
        const s8 = estimateVolunteerRequirements({
            incident: {
                _id: new mongoose.Types.ObjectId(),
                orgId: orgA._id,
                urgency: 'critical',
                affectedCount: { reported: 20, verified: 20 },
                trappedCount: { reported: 10, verified: 10 },
                injuredCount: { reported: 6, verified: 6 },
                rescuedCount: 2,
                fulfilledResources: [{ resource: 'water', quantity: 5 }],
                status: 'open',
            },
            urgentNeeds: ['boat', 'medical', 'water', 'food'],
            availableVolunteers: [vCap4, vMedic],
        });
        assert.equal(s8.requirements.rescue.remaining, 8);
        assert.equal(s8.requirements.rescue.availableCapacity, 4);
        assert.equal(s8.requirements.medical.remaining, 6);
        assert.equal(s8.requirements.medical.availableCapacity, 3);
        assert.equal(s8.requirements.water.remaining, 15);
        assert.equal(s8.requirements.water.availableCapacity, 10);
        assert.equal(s8.requirements.food.remaining, 20);
        assert.equal(s8.requirements.boat.availableCapacity, 1);
        console.log('PASS 8: Multiple resource requirements calculated separately');

        // 9. Organization isolation
        const vOrgB = {
            _id: new mongoose.Types.ObjectId(),
            orgId: orgB._id,
            availability: 'available',
            equipment: ['boat'],
            skills: ['water_rescue'],
            verifiedCapacity: { rescue: 20, boat: 5 },
            activeAssignmentId: null,
        };
        const s9 = estimateVolunteerRequirements({
            incident: {
                _id: new mongoose.Types.ObjectId(),
                orgId: orgA._id,
                urgency: 'critical',
                trappedCount: { reported: 10, verified: 10 },
                status: 'open',
            },
            urgentNeeds: ['boat'],
            availableVolunteers: [vOrgB],
        });
        assert.equal(s9.requirements.rescue.availableCapacity, 0);
        assert.equal(s9.suggestedVolunteers.length, 0);
        console.log('PASS 9: Organization isolation prevents cross-org volunteer matching');

        // 10. Recalculation in MongoDB after incident & volunteer availability updates (no auto-dispatch)
        const dbVol1 = await Volunteer.create({
            name: 'DB Vol 1',
            phone: `+9161${String(tag).slice(-8)}`,
            equipment: ['boat'],
            skills: ['water_rescue', 'boat_operation'],
            verifiedCapacity: { rescue: 4, boat: 1 },
            capacityVerifiedAt: new Date(),
            location: { type: 'Point', coordinates: [77.364, 28.621] },
            availability: 'available',
            orgId: orgA._id,
        });
        const dbVol2 = await Volunteer.create({
            name: 'DB Vol 2',
            phone: `+9162${String(tag).slice(-8)}`,
            equipment: ['rope'],
            skills: ['search_and_rescue'],
            verifiedCapacity: { rescue: 4 },
            capacityVerifiedAt: new Date(),
            location: { type: 'Point', coordinates: [77.3645, 28.6215] },
            availability: 'offline', // initially offline
            orgId: orgA._id,
        });
        await Volunteer.create({
            name: 'DB Vol OrgB',
            phone: `+9163${String(tag).slice(-8)}`,
            equipment: ['boat'],
            skills: ['water_rescue'],
            verifiedCapacity: { rescue: 50 },
            location: { type: 'Point', coordinates: [77.364, 28.621] },
            availability: 'available',
            orgId: orgB._id,
        });

        const dbIncident = await Incident.create({
            orgId: orgA._id,
            type: 'flood',
            urgency: 'critical',
            summary: 'Trapped in flooded Sector 62',
            locationText: 'Sector 62, Noida',
            location: { type: 'Point', coordinates: [77.3643, 28.6211] },
            trappedCount: { reported: 12, verified: 12 },
            rescuedCount: 2, // remaining = 10
            status: 'open',
        });

        const recalc1 = await recalculateIncidentVolunteerRequirements(
            dbIncident._id,
            { urgentNeeds: ['rescue'] }
        );
        assert.equal(recalc1.requirements.rescue.remaining, 10);
        assert.equal(recalc1.requirements.rescue.availableCapacity, 4);
        assert.equal(recalc1.requirements.rescue.shortage, 6);
        assert.equal(recalc1.volunteerRequirement.estimatedAdditionalVolunteers, 2);
        assert.equal(recalc1.status, 'awaiting_volunteer');

        // Now DB Vol 2 comes online and incident verified trapped count updates to 10 (remaining = 8)
        await Volunteer.updateOne(
            { _id: dbVol2._id },
            { $set: { availability: 'available' } }
        );
        await Incident.updateOne(
            { _id: dbIncident._id },
            { $set: { 'trappedCount.verified': 10 } }
        );

        const recalc2 = await recalculateIncidentVolunteerRequirements(
            dbIncident._id
        );
        assert.equal(recalc2.requirements.rescue.remaining, 8);
        assert.equal(recalc2.requirements.rescue.availableCapacity, 8);
        assert.equal(recalc2.requirements.rescue.shortage, 0);
        assert.equal(recalc2.volunteerRequirement.estimatedAdditionalVolunteers, 0);
        assert.equal(recalc2.suggestedVolunteers.length, 2);

        const finalInc = await Incident.findById(dbIncident._id).lean();
        const finalVol1 = await Volunteer.findById(dbVol1._id).lean();
        assert.equal(finalInc.assignedVolunteerId, null); // No auto-dispatch!
        assert.equal(finalVol1.availability, 'available');
        console.log('PASS 10: MongoDB recalculation updates shortages & estimates without auto-dispatch');

        console.log('\nALL 10 VOLUNTEER ESTIMATION SCENARIOS PASSED');
    } finally {
        await Incident.deleteMany({ orgId: { $in: [orgA._id, orgB._id] } });
        await Volunteer.deleteMany({ orgId: { $in: [orgA._id, orgB._id] } });
        await Organization.deleteMany({ _id: { $in: [orgA._id, orgB._id] } });
        await mongoose.disconnect();
    }
};

runTests().catch((err) => {
    console.error('VOLUNTEER ESTIMATION TEST FAILED:', err);
    process.exit(1);
});
