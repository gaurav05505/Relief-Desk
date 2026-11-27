import Incident from '../../models/Incident.model.js';
import Volunteer from '../../models/Volunteer.model.js';
import {
    evaluateIncidentResources,
    extractVolunteerVerifiedCapacities,
    isVolunteerEligibleForOrg,
} from './resourceGap.service.js';

const VOLUNTEER_SEARCH_RADIUS_METERS = 25000;
const TERMINAL_OR_DISPATCHED_STATUSES = new Set([
    'dispatched',
    'resolved',
    'closed',
    'rejected',
]);

const dedupeVolunteersById = (volunteers = []) => {
    const seen = new Set();
    const unique = [];

    for (const vol of volunteers) {
        if (!vol) continue;
        const id = vol._id ? vol._id.toString() : null;
        if (id) {
            if (seen.has(id)) continue;
            seen.add(id);
        }
        unique.push(vol);
    }

    return unique;
};

export const findEligibleOrgVolunteers = async ({
    orgId,
    coordinates = null,
    declinedVolunteerIds = [],
    radiusMeters = VOLUNTEER_SEARCH_RADIUS_METERS,
    limit = 50,
}) => {
    if (!orgId) {
        return [];
    }

    const baseQuery = {
        orgId,
        availability: 'available',
        activeAssignmentId: null,
        needsAssistance: false,
    };

    if (Array.isArray(declinedVolunteerIds) && declinedVolunteerIds.length > 0) {
        baseQuery._id = { $nin: declinedVolunteerIds };
    }

    if (Array.isArray(coordinates) && coordinates.length === 2) {
        return Volunteer.aggregate([
            {
                $geoNear: {
                    near: {
                        type: 'Point',
                        coordinates,
                    },
                    distanceField: 'distanceMeters',
                    maxDistance: radiusMeters,
                    spherical: true,
                    query: {
                        ...baseQuery,
                        'location.coordinates': { $exists: true },
                    },
                },
            },
            { $limit: limit },
        ]);
    }

    return Volunteer.find(baseQuery).limit(limit).lean();
};

export const rankSuitableVolunteers = ({
    orgId = null,
    volunteers = [],
    requiredEquipment = [],
    requiredSkills = [],
    shortages = [],
    declinedVolunteerIds = [],
    limit = 5,
} = {}) => {
    const declinedSet = new Set(
        (declinedVolunteerIds || []).map((id) => id.toString())
    );
    const reqEquipmentSet = new Set(
        (requiredEquipment || []).map((e) => e.toLowerCase())
    );
    const reqSkillsSet = new Set(
        (requiredSkills || []).map((s) => s.toLowerCase())
    );
    const neededResources = new Set(
        (shortages || [])
            .filter((s) => s.remaining > 0)
            .map((s) => s.resource)
    );

    const eligible = dedupeVolunteersById(volunteers).filter((vol) => {
        if (!isVolunteerEligibleForOrg(vol, orgId)) return false;
        if (vol._id && declinedSet.has(vol._id.toString())) return false;
        return true;
    });

    const ranked = eligible
        .map((vol) => {
            const matchedEquipment = (vol.equipment || []).filter((eq) =>
                reqEquipmentSet.has(eq.toLowerCase())
            );
            const matchedSkills = (vol.skills || []).filter((sk) =>
                reqSkillsSet.has(sk.toLowerCase())
            );

            const { capacityStatus, capacities } =
                extractVolunteerVerifiedCapacities(vol);

            let matchedVerifiedCapacity = null;
            if (capacityStatus === 'verified') {
                const relevantSum = Object.entries(capacities).reduce(
                    (sum, [res, val]) =>
                        neededResources.size === 0 || neededResources.has(res)
                            ? sum + val
                            : sum,
                    0
                );
                matchedVerifiedCapacity =
                    relevantSum > 0
                        ? relevantSum
                        : Object.values(capacities).reduce((s, v) => s + v, 0);
            }

            const distancePenalty =
                typeof vol.distanceMeters === 'number'
                    ? vol.distanceMeters / 1000
                    : 0;
            const capacityBonus =
                matchedVerifiedCapacity !== null
                    ? Math.min(10, matchedVerifiedCapacity) + 2
                    : 0;

            const score = Math.max(
                0,
                Number(
                    (
                        matchedEquipment.length * 10 +
                        matchedSkills.length * 8 +
                        capacityBonus -
                        distancePenalty
                    ).toFixed(2)
                )
            );

            return {
                volunteerId: vol._id,
                distanceMeters:
                    typeof vol.distanceMeters === 'number'
                        ? Math.round(vol.distanceMeters)
                        : null,
                score,
                matchedEquipment,
                matchedSkills,
                capacity:
                    capacityStatus === 'verified'
                        ? capacities.rescue ?? matchedVerifiedCapacity
                        : null,
                capacityStatus,
                verifiedCapacity:
                    capacityStatus === 'verified' ? capacities : null,
            };
        })
        .sort((a, b) => b.score - a.score);

    return ranked.slice(0, limit);
};

const computeAdditionalVolunteerEstimate = ({
    shortages = [],
    eligibleVolunteers = [],
    capacityStats = {},
}) => {
    const remainingTotal = shortages.reduce((sum, s) => sum + s.remaining, 0);
    const shortageItems = shortages.filter((s) => s.shortage > 0);

    if (remainingTotal === 0) {
        return {
            estimatedAdditionalVolunteers: 0,
            confidence: 'fulfilled',
        };
    }

    if (shortageItems.length === 0) {
        // Available verified volunteer pool already covers all remaining requirements
        return {
            estimatedAdditionalVolunteers: 0,
            confidence: 'high',
        };
    }

    if (capacityStats.eligibleVolunteerCount === 0) {
        return {
            estimatedAdditionalVolunteers: null,
            confidence: 'no_volunteers_available',
        };
    }

    // If any eligible volunteer lacks verified capacity while shortage remains,
    // we cannot safely compute the missing headcount without guessing.
    if (
        capacityStats.verifiedCapacityVolunteers === 0 ||
        capacityStats.unknownCapacityVolunteers > 0
    ) {
        return {
            estimatedAdditionalVolunteers: null,
            confidence: 'insufficient_capacity_data',
        };
    }

    const perResourceEstimates = [];

    for (const item of shortageItems) {
        const capableCapacities = [];

        for (const vol of eligibleVolunteers) {
            const { capacityStatus, capacities } =
                extractVolunteerVerifiedCapacities(vol);
            if (
                capacityStatus === 'verified' &&
                typeof capacities[item.resource] === 'number' &&
                capacities[item.resource] > 0
            ) {
                capableCapacities.push(capacities[item.resource]);
            }
        }

        if (capableCapacities.length === 0) {
            // No verified capacity sample exists for this specific shortage resource
            return {
                estimatedAdditionalVolunteers: null,
                confidence: 'insufficient_capacity_data',
            };
        }

        const avgCapacity =
            capableCapacities.reduce((sum, v) => sum + v, 0) /
            capableCapacities.length;

        perResourceEstimates.push(Math.ceil(item.shortage / avgCapacity));
    }

    // Bottleneck estimate across required resource shortages
    const estimatedAdditionalVolunteers =
        perResourceEstimates.length > 0 ? Math.max(...perResourceEstimates) : 0;

    return {
        estimatedAdditionalVolunteers,
        confidence: perResourceEstimates.length === 1 ? 'high' : 'medium',
    };
};

export const estimateVolunteerRequirements = ({
    incident = {},
    urgentNeeds = [],
    availableVolunteers = [],
    fulfilledByResource = {},
    declinedVolunteerIds = incident?.declinedVolunteerIds || [],
    recommendationLimit = 5,
} = {}) => {
    const eligibleVolunteers = dedupeVolunteersById(availableVolunteers).filter(
        (vol) =>
            isVolunteerEligibleForOrg(vol, incident?.orgId || null) &&
            !(declinedVolunteerIds || []).some(
                (id) => vol._id && id.toString() === vol._id.toString()
            )
    );

    const {
        requiredResources,
        requiredEquipment,
        requiredSkills,
        resourceShortages,
        capacityStats,
    } = evaluateIncidentResources({
        incident,
        urgentNeeds,
        availableVolunteers: eligibleVolunteers,
        fulfilledByResource,
    });

    const suggestedVolunteers = rankSuitableVolunteers({
        orgId: incident?.orgId || null,
        volunteers: eligibleVolunteers,
        requiredEquipment,
        requiredSkills,
        shortages: resourceShortages,
        declinedVolunteerIds,
        limit: recommendationLimit,
    });

    const { estimatedAdditionalVolunteers, confidence } =
        computeAdditionalVolunteerEstimate({
            shortages: resourceShortages,
            eligibleVolunteers,
            capacityStats,
        });

    const requirements = {};
    for (const item of resourceShortages) {
        requirements[item.resource] = {
            required: item.required,
            fulfilled: item.fulfilled,
            remaining: item.remaining,
            availableCapacity: item.availableCapacity,
            shortage: item.shortage,
            unit: item.unit,
        };
    }

    const volunteerRequirement = {
        estimatedAdditionalVolunteers,
        requiredSkills,
        requiredEquipment,
        confidence,
    };

    const hasRemainingNeed = resourceShortages.some((s) => s.remaining > 0);
    const currentStatus = incident?.status;
    let nextStatus = currentStatus || 'open';

    if (
        !TERMINAL_OR_DISPATCHED_STATUSES.has(currentStatus) &&
        currentStatus !== 'pending_review'
    ) {
        nextStatus = hasRemainingNeed ? 'awaiting_volunteer' : 'open';
    }

    return {
        incidentId: incident?._id ? incident._id.toString() : null,
        requirements,
        requiredResources,
        requiredEquipment,
        requiredSkills,
        resourceShortages,
        volunteerRequirement,
        suggestedVolunteers,
        suggestedVolunteerId: suggestedVolunteers[0]?.volunteerId || null,
        capacityStats,
        status: nextStatus,
    };
};

export const recalculateIncidentVolunteerRequirements = async (
    incidentId,
    { urgentNeeds = [] } = {}
) => {
    const incident = await Incident.findById(incidentId);
    if (!incident) {
        throw new Error('Incident not found');
    }

    const eligibleVolunteers = await findEligibleOrgVolunteers({
        orgId: incident.orgId,
        coordinates: incident.location?.coordinates || null,
        declinedVolunteerIds: incident.declinedVolunteerIds || [],
    });

    const estimation = estimateVolunteerRequirements({
        incident,
        urgentNeeds,
        availableVolunteers: eligibleVolunteers,
        declinedVolunteerIds: incident.declinedVolunteerIds || [],
    });

    incident.requiredResources = estimation.requiredResources;
    incident.requiredEquipment = estimation.requiredEquipment;
    incident.requiredSkills = estimation.requiredSkills;
    incident.resourceShortages = estimation.resourceShortages;
    incident.volunteerRequirement = estimation.volunteerRequirement;
    incident.suggestedVolunteers = estimation.suggestedVolunteers;
    incident.suggestedVolunteerId = estimation.suggestedVolunteerId;
    incident.status = estimation.status;

    await incident.save();

    return {
        incidentId: incident._id.toString(),
        requirements: estimation.requirements,
        volunteerRequirement: estimation.volunteerRequirement,
        suggestedVolunteers: estimation.suggestedVolunteers,
        status: incident.status,
    };
};
