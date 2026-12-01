import bcrypt from 'bcryptjs';
import Organization from '../../models/Organization.model.js';
import User from '../../models/User.model.js';
import Volunteer from '../../models/Volunteer.model.js';
import Incident from '../../models/Incident.model.js';
import Assignment from '../../models/Assignment.model.js';
import Message from '../../models/Message.model.js';
import Notification from '../../models/Notification.model.js';
import ResourceFulfillment from '../../models/ResourceFulfillment.model.js';

export const DEMO_ORG_SLUG = 'relief-desk-demo-ngo';
export const DEMO_ORG_NAME = 'Relief Desk Demo NGO (Simulated)';
export const DEMO_COORDINATOR_EMAIL = 'demo.coordinator@reliefdesk.demo';
export const DEMO_DEFAULT_PASSWORD = 'DemoPassword123!';

const DEMO_VOLUNTEERS = [
    {
        name: 'Aarav Mehta (Simulated)',
        email: 'sim.vol.1@reliefdesk.demo',
        phone: '+919900000101',
        skills: ['water_rescue', 'evacuation', 'boat_operation'],
        equipment: ['boat', 'raft', 'rope', 'rescue_kit'],
        declaredCapacity: { rescue: 6, boat: 1, water: 30 },
        verifiedCapacity: { rescue: 6, boat: 1, water: 30 },
        location: [77.5012, 28.4735],
        locationText: 'Knowledge Park III Sector Gate, Greater Noida',
    },
    {
        name: 'Priya Nair (Simulated)',
        email: 'sim.vol.2@reliefdesk.demo',
        phone: '+919900000102',
        skills: ['medical_aid', 'first_aid', 'triage'],
        equipment: ['medical_kit', 'ambulance', 'oxygen', 'stretcher'],
        declaredCapacity: { medical: 5, oxygen: 4, rescue: 3 },
        verifiedCapacity: { medical: 5, oxygen: 4, rescue: 3 },
        location: [77.5065, 28.4765],
        locationText: 'Sharda Hospital Corridor, Greater Noida',
    },
    {
        name: 'Kabir Verma (Simulated)',
        email: 'sim.vol.3@reliefdesk.demo',
        phone: '+919900000103',
        skills: ['firefighting', 'search_and_rescue', 'evacuation'],
        equipment: ['fire_extinguisher', 'ladder', 'rope', 'vehicle'],
        declaredCapacity: { rescue: 5, transport: 4 },
        verifiedCapacity: { rescue: 5, transport: 4 },
        location: [77.4988, 28.4782],
        locationText: 'Alpha I Commercial Belt, Greater Noida',
    },
    {
        name: 'Ananya Iyer (Simulated)',
        email: 'sim.vol.4@reliefdesk.demo',
        phone: '+919900000104',
        skills: ['supply_distribution', 'first_aid', 'shelter'],
        equipment: ['vehicle', 'water', 'food_packs', 'blankets', 'medical_kit'],
        declaredCapacity: { water: 80, food: 60, blankets: 25 },
        verifiedCapacity: { water: 80, food: 60, blankets: 25 },
        location: [77.5112, 28.4718],
        locationText: 'Pari Chowk Relief Hub, Greater Noida',
    },
    {
        name: 'Rohan Kapoor (Simulated)',
        email: 'sim.vol.5@reliefdesk.demo',
        phone: '+919900000105',
        skills: ['water_rescue', 'search_and_rescue', 'first_aid'],
        equipment: ['boat', 'rope', 'medical_kit', 'flashlight'],
        declaredCapacity: { rescue: 4, boat: 1, medical: 2 },
        verifiedCapacity: { rescue: 4, boat: 1, medical: 2 },
        location: [77.4955, 28.471],
        locationText: 'Knowledge Park II Metro, Greater Noida',
    },
    {
        name: 'Neha Singh (Simulated)',
        email: 'sim.vol.6@reliefdesk.demo',
        phone: '+919900000106',
        skills: ['medical_aid', 'triage', 'first_aid'],
        equipment: ['medical_kit', 'oxygen', 'water'],
        declaredCapacity: { medical: 4, oxygen: 2, water: 20 },
        verifiedCapacity: { medical: 4, oxygen: 2, water: 20 },
        location: [77.5038, 28.4812],
        locationText: 'Beta I Community Center, Greater Noida',
    },
    {
        name: 'Vikram Joshi (Simulated)',
        email: 'sim.vol.7@reliefdesk.demo',
        phone: '+919900000107',
        skills: ['evacuation', 'logistics', 'supply_distribution'],
        equipment: ['vehicle', 'food_packs', 'water', 'generator'],
        declaredCapacity: { transport: 6, food: 50, water: 60 },
        verifiedCapacity: { transport: 6, food: 50, water: 60 },
        location: [77.5145, 28.4795],
        locationText: 'Delta I Sector Gate, Greater Noida',
    },
    {
        name: 'Sana Khan (Simulated)',
        email: 'sim.vol.8@reliefdesk.demo',
        phone: '+919900000108',
        skills: ['firefighting', 'first_aid', 'rescue'],
        equipment: ['fire_extinguisher', 'medical_kit', 'rope'],
        declaredCapacity: { rescue: 3, medical: 3 },
        verifiedCapacity: { rescue: 3, medical: 3 },
        location: [77.4922, 28.4755],
        locationText: 'Yamuna Expressway Ramp, Greater Noida',
    },
    {
        name: 'Devansh Patel (Simulated)',
        email: 'sim.vol.9@reliefdesk.demo',
        phone: '+919900000109',
        skills: ['search_and_rescue', 'water_rescue', 'evacuation'],
        equipment: ['raft', 'rope', 'rescue_kit', 'water'],
        declaredCapacity: { rescue: 5, water: 25 },
        verifiedCapacity: { rescue: 5, water: 25 },
        location: [77.5082, 28.4692],
        locationText: 'Gamma II Park, Greater Noida',
    },
];

export const isDemoEnvironmentEnabled = () => {
    if (process.env.NODE_ENV === 'production') return false;
    return process.env.ENABLE_DEMO_SIMULATION !== 'false';
};

export const ensureDemoOrganization = async () => {
    if (!isDemoEnvironmentEnabled()) {
        const error = new Error('Demo organization seeding is disabled in production');
        error.statusCode = 403;
        throw error;
    }
    let org = await Organization.findOne({ slug: DEMO_ORG_SLUG });
    if (!org) {
        org = await Organization.create({
            name: DEMO_ORG_NAME,
            slug: DEMO_ORG_SLUG,
            type: 'NGO',
            region: 'Greater Noida',
            mapCenter: {
                type: 'Point',
                coordinates: [77.5015, 28.4744],
            },
            isDemo: true,
        });
    } else if (!org.isDemo) {
        org.isDemo = true;
        await org.save();
    }

    const passwordHash = await bcrypt.hash(DEMO_DEFAULT_PASSWORD, 10);

    let coordinator = await User.findOne({ email: DEMO_COORDINATOR_EMAIL });
    if (!coordinator) {
        coordinator = await User.create({
            name: 'Demo Operations Coordinator (Simulated)',
            email: DEMO_COORDINATOR_EMAIL,
            passwordHash,
            role: 'coordinator',
            orgIds: [org._id],
            isSimulated: true,
        });
    } else {
        const hasOrg = (coordinator.orgIds || []).some(
            (id) => id.toString() === org._id.toString()
        );
        if (!hasOrg) {
            coordinator.orgIds.push(org._id);
        }
        coordinator.isSimulated = true;
        await coordinator.save();
    }

    const volunteers = [];
    for (const spec of DEMO_VOLUNTEERS) {
        let user = await User.findOne({ email: spec.email });
        if (!user) {
            user = await User.create({
                name: spec.name,
                email: spec.email,
                passwordHash,
                role: 'volunteer',
                orgIds: [org._id],
                isSimulated: true,
            });
        }

        let vol = await Volunteer.findOne({ phone: spec.phone });
        if (!vol) {
            vol = await Volunteer.create({
                userId: user._id,
                name: spec.name,
                phone: spec.phone,
                skills: spec.skills,
                equipment: spec.equipment,
                declaredCapacity: spec.declaredCapacity,
                verifiedCapacity: spec.verifiedCapacity,
                capacityVerifiedAt: new Date(),
                locationText: spec.locationText,
                location: {
                    type: 'Point',
                    coordinates: spec.location,
                },
                locationUpdatedAt: new Date(),
                availability: 'available',
                orgId: org._id,
                isSimulated: true,
            });
        } else {
            vol.userId = user._id;
            vol.orgId = org._id;
            vol.isSimulated = true;
            await vol.save();
        }
        volunteers.push(vol);
    }

    return { organization: org, coordinator, volunteers };
};

export const getDemoVolunteerBaseSpec = (phone) =>
    DEMO_VOLUNTEERS.find((v) => v.phone === phone) || null;

export const resetDemoOrganizationData = async () => {
    if (!isDemoEnvironmentEnabled()) {
        const error = new Error('Demo organization reset is disabled in production');
        error.statusCode = 403;
        throw error;
    }
    const org = await Organization.findOne({ slug: DEMO_ORG_SLUG });
    if (org) {
        await Promise.all([
            ResourceFulfillment.deleteMany({ orgId: org._id }),
            Notification.deleteMany({ orgId: org._id }),
            Assignment.deleteMany({ orgId: org._id }),
            Incident.deleteMany({ orgId: org._id }),
            Message.deleteMany({ orgId: org._id }),
        ]);

        // Restore all simulated demo volunteers to their initial available locations
        for (const spec of DEMO_VOLUNTEERS) {
            await Volunteer.updateOne(
                { phone: spec.phone, orgId: org._id },
                {
                    $set: {
                        availability: 'available',
                        activeAssignmentId: null,
                        needsAssistance: false,
                        location: {
                            type: 'Point',
                            coordinates: spec.location,
                        },
                        locationText: spec.locationText,
                        locationUpdatedAt: new Date(),
                    },
                }
            );
        }
    }

    return ensureDemoOrganization();
};
