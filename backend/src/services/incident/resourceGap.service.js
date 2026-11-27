const RESOURCE_ALIASES = new Map([
    ['rescue', 'rescue'],
    ['rescue team', 'rescue'],
    ['evacuation', 'rescue'],
    ['boat', 'boat'],
    ['boats', 'boat'],
    ['medical', 'medical'],
    ['medical assistance', 'medical'],
    ['ambulance', 'medical'],
    ['first aid', 'medical'],
    ['first_aid', 'medical'],
    ['doctor', 'medical'],
    ['food', 'food'],
    ['rations', 'food'],
    ['water', 'water'],
    ['drinking water', 'water'],
    ['clean water', 'water'],
    ['shelter', 'shelter'],
    ['tent', 'shelter'],
    ['tents', 'shelter'],
    ['fire', 'fire_suppression'],
    ['fire truck', 'fire_suppression'],
    ['firefighters', 'fire_suppression'],
]);

const RESOURCE_UNITS = {
    rescue: 'people',
    medical: 'people',
    food: 'people',
    water: 'people',
    shelter: 'people',
    boat: 'boats',
    fire_suppression: 'teams',
};

const EQUIPMENT_CAPACITY_MAP = {
    boat: { rescue: 4, boat: 1 },
    raft: { rescue: 6, boat: 1 },
    vehicle: { rescue: 4 },
    ambulance: { rescue: 2, medical: 3 },
    rope: { rescue: 2 },
    rescue_kit: { rescue: 3 },
    first_aid: { medical: 3, rescue: 1 },
    medical_kit: { medical: 4 },
    supplies: { food: 5, water: 5 },
    food: { food: 5 },
    water: { water: 5 },
    shelter: { shelter: 5 },
    tent: { shelter: 4 },
    fire_extinguisher: { fire_suppression: 1 },
};

const EQUIPMENT_FOR_RESOURCE = {
    rescue: ['boat', 'raft', 'rope', 'rescue_kit', 'vehicle'],
    boat: ['boat', 'raft'],
    medical: ['first_aid', 'medical_kit', 'ambulance'],
    food: ['supplies', 'food', 'vehicle'],
    water: ['supplies', 'water', 'vehicle'],
    shelter: ['supplies', 'shelter', 'tent'],
    fire_suppression: ['fire_extinguisher'],
};

const SKILLS_FOR_RESOURCE = {
    rescue: ['water_rescue', 'evacuation', 'search_and_rescue'],
    boat: ['boat_operation', 'water_rescue'],
    medical: ['first_aid', 'triage', 'paramedic'],
    food: ['logistics', 'distribution'],
    water: ['logistics', 'distribution'],
    shelter: ['shelter_management'],
    fire_suppression: ['firefighting'],
};

export const normalizeResourceName = (rawName) => {
    if (!rawName || typeof rawName !== 'string') {
        return null;
    }

    const cleaned = rawName.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!cleaned) {
        return null;
    }

    return RESOURCE_ALIASES.get(cleaned) || cleaned.replace(/\s+/g, '_');
};

export const resolveEffectiveCount = (metric, fallback = 0) => {
    if (metric && typeof metric.verified === 'number' && metric.verified >= 0) {
        return { value: metric.verified, source: 'verified' };
    }
    if (metric && typeof metric.reported === 'number' && metric.reported >= 0) {
        return { value: metric.reported, source: 'reported' };
    }
    return {
        value: typeof fallback === 'number' && fallback >= 0 ? fallback : 0,
        source: 'reported',
    };
};

const readCapacitySource = (rawCapacity) => {
    if (!rawCapacity) return [];
    if (rawCapacity instanceof Map) {
        return Array.from(rawCapacity.entries());
    }
    if (typeof rawCapacity === 'object' && !Array.isArray(rawCapacity)) {
        return Object.entries(rawCapacity);
    }
    return [];
};

export const extractVolunteerVerifiedCapacities = (volunteer) => {
    if (!volunteer) {
        return { capacityStatus: 'unknown', capacities: {} };
    }

    const capacities = {};
    let hasAnyVerified = false;

    const entries = [
        ...readCapacitySource(volunteer.verifiedCapacity),
        ...readCapacitySource(volunteer.resourceCapacities),
    ];

    for (const [rawKey, rawVal] of entries) {
        const normalized = normalizeResourceName(rawKey);
        if (
            normalized &&
            typeof rawVal === 'number' &&
            Number.isFinite(rawVal) &&
            rawVal >= 0
        ) {
            capacities[normalized] = rawVal;
            hasAnyVerified = true;
        }
    }

    if (!hasAnyVerified) {
        return { capacityStatus: 'unknown', capacities: {} };
    }

    return { capacityStatus: 'verified', capacities };
};

export const computeVolunteerResourceCapacities = (
    volunteer,
    { allowEquipmentFallback = false } = {}
) => {
    const verified = extractVolunteerVerifiedCapacities(volunteer);
    if (verified.capacityStatus === 'verified') {
        return verified.capacities;
    }

    if (!allowEquipmentFallback || !volunteer) {
        return {};
    }

    const capacities = {};
    const equipmentList = Array.isArray(volunteer.equipment)
        ? volunteer.equipment
        : [];

    for (const rawItem of equipmentList) {
        if (!rawItem || typeof rawItem !== 'string') continue;
        const eqKey = rawItem.trim().toLowerCase().replace(/\s+/g, '_');
        if (!eqKey) continue;

        const mapped = EQUIPMENT_CAPACITY_MAP[eqKey];
        if (mapped) {
            for (const [resource, amount] of Object.entries(mapped)) {
                capacities[resource] = (capacities[resource] || 0) + amount;
            }
        }
    }

    return capacities;
};

export const isVolunteerEligibleForOrg = (volunteer, orgId = null) => {
    if (!volunteer) return false;
    if (orgId && volunteer.orgId?.toString() !== orgId.toString()) {
        return false;
    }
    if (volunteer.availability !== 'available') {
        return false;
    }
    if (volunteer.activeAssignmentId) {
        return false;
    }
    if (volunteer.needsAssistance) {
        return false;
    }
    return true;
};

export const deriveIncidentRequirements = ({
    incident = {},
    urgentNeeds = [],
} = {}) => {
    const urgency = incident.urgency || 'medium';
    const affected = resolveEffectiveCount(
        incident.affectedCount,
        incident.peopleCount || 0
    );
    const trapped = resolveEffectiveCount(incident.trappedCount, 0);
    const injured = resolveEffectiveCount(incident.injuredCount, 0);

    const requirementsMap = new Map();

    const upsertRequirement = (
        resource,
        quantity,
        source,
        priority = urgency,
        unit = null
    ) => {
        if (!resource || quantity <= 0) return;
        const resolvedUnit = unit || RESOURCE_UNITS[resource] || 'units';
        const existing = requirementsMap.get(resource);
        if (existing) {
            if (existing.source === 'manual' && source !== 'manual') {
                return;
            }
            if (
                source === 'manual' ||
                (source === 'verified' && existing.source !== 'verified')
            ) {
                requirementsMap.set(resource, {
                    resource,
                    quantity,
                    unit: resolvedUnit,
                    priority,
                    source,
                });
            } else if (source === existing.source) {
                existing.quantity = Math.max(existing.quantity, quantity);
            }
            return;
        }

        requirementsMap.set(resource, {
            resource,
            quantity,
            unit: resolvedUnit,
            priority,
            source,
        });
    };

    const COUNT_DRIVEN_RESOURCES = new Set([
        'rescue',
        'medical',
        'boat',
        'food',
        'water',
        'shelter',
    ]);

    const existingResourceNames = [];
    if (Array.isArray(incident.requiredResources)) {
        for (const req of incident.requiredResources) {
            const normalized = normalizeResourceName(req?.resource);
            if (!normalized) continue;
            if (req.source !== 'manual' && COUNT_DRIVEN_RESOURCES.has(normalized)) {
                existingResourceNames.push(normalized);
                continue;
            }
            upsertRequirement(
                normalized,
                typeof req.quantity === 'number' ? req.quantity : 1,
                req.source || 'reported',
                req.priority || urgency,
                req.unit || null
            );
        }
    }

    const normalizedNeeds = Array.from(
        new Set([
            ...existingResourceNames,
            ...urgentNeeds.map(normalizeResourceName).filter(Boolean),
        ])
    );

    const rescuePeopleNeeded =
        trapped.value > 0
            ? trapped.value
            : normalizedNeeds.includes('rescue') || normalizedNeeds.includes('boat')
              ? Math.max(1, affected.value)
              : 0;

    if (rescuePeopleNeeded > 0) {
        const rescueSource =
            trapped.value > 0 ? trapped.source : affected.source;
        upsertRequirement('rescue', rescuePeopleNeeded, rescueSource, urgency);
    }

    if (injured.value > 0 || normalizedNeeds.includes('medical')) {
        const medQty =
            injured.value > 0 ? injured.value : Math.max(1, affected.value);
        upsertRequirement('medical', medQty, injured.source, urgency);
    }

    for (const need of normalizedNeeds) {
        if (need === 'rescue' || need === 'medical') continue;

        let qty = 1;
        let source = 'reported';

        if (need === 'boat') {
            const peopleForBoats = Math.max(
                1,
                rescuePeopleNeeded || affected.value
            );
            qty = Math.max(1, Math.ceil(peopleForBoats / 4));
            source = trapped.value > 0 ? trapped.source : affected.source;
        } else if (need === 'food' || need === 'water' || need === 'shelter') {
            qty = Math.max(1, affected.value);
            source = affected.source;
        }

        upsertRequirement(need, qty, source, urgency);
    }

    const requiredResources = Array.from(requirementsMap.values());
    const requiredEquipmentSet = new Set(
        Array.isArray(incident.requiredEquipment) ? incident.requiredEquipment : []
    );
    const requiredSkillsSet = new Set(
        Array.isArray(incident.requiredSkills) ? incident.requiredSkills : []
    );

    for (const req of requiredResources) {
        for (const eq of EQUIPMENT_FOR_RESOURCE[req.resource] || []) {
            requiredEquipmentSet.add(eq);
        }
        for (const sk of SKILLS_FOR_RESOURCE[req.resource] || []) {
            requiredSkillsSet.add(sk);
        }
    }

    return {
        requiredResources,
        requiredEquipment: Array.from(requiredEquipmentSet),
        requiredSkills: Array.from(requiredSkillsSet),
    };
};

export const calculateResourceGaps = ({
    orgId = null,
    requiredResources = [],
    fulfilledResources = [],
    fulfilledByResource = {},
    availableResources = [],
    availableVolunteers = [],
    rescuedCount = 0,
    allowEquipmentFallback = false,
} = {}) => {
    const fulfilledMap = new Map();

    for (const item of fulfilledResources || []) {
        const normalized = normalizeResourceName(item?.resource);
        if (!normalized) continue;
        const qty =
            typeof item.quantity === 'number' && item.quantity >= 0
                ? item.quantity
                : 0;
        fulfilledMap.set(normalized, (fulfilledMap.get(normalized) || 0) + qty);
    }

    for (const [key, val] of Object.entries(fulfilledByResource || {})) {
        const normalized = normalizeResourceName(key);
        if (normalized && typeof val === 'number' && val >= 0) {
            fulfilledMap.set(
                normalized,
                Math.max(fulfilledMap.get(normalized) || 0, val)
            );
        }
    }

    if (typeof rescuedCount === 'number' && rescuedCount > 0) {
        fulfilledMap.set(
            'rescue',
            Math.max(fulfilledMap.get('rescue') || 0, rescuedCount)
        );
    }

    const capacityMap = new Map();
    const countedVolunteerIds = new Set();

    for (const item of availableResources || []) {
        const normalized = normalizeResourceName(item?.resource);
        if (!normalized) continue;
        const qty =
            typeof item.quantity === 'number' && item.quantity >= 0
                ? item.quantity
                : 0;
        capacityMap.set(normalized, (capacityMap.get(normalized) || 0) + qty);
        if (item.volunteerId) {
            countedVolunteerIds.add(item.volunteerId.toString());
        }
    }

    let eligibleVolunteerCount = 0;
    let unknownCapacityVolunteers = 0;
    let verifiedCapacityVolunteers = 0;

    for (const volunteer of availableVolunteers || []) {
        if (!isVolunteerEligibleForOrg(volunteer, orgId)) {
            continue;
        }

        const volId = volunteer._id ? volunteer._id.toString() : null;
        if (volId && countedVolunteerIds.has(volId)) {
            continue;
        }
        if (volId) {
            countedVolunteerIds.add(volId);
        }

        eligibleVolunteerCount++;

        const { capacityStatus, capacities } =
            extractVolunteerVerifiedCapacities(volunteer);

        if (capacityStatus === 'verified') {
            verifiedCapacityVolunteers++;
            for (const [resource, amount] of Object.entries(capacities)) {
                capacityMap.set(resource, (capacityMap.get(resource) || 0) + amount);
            }
        } else {
            unknownCapacityVolunteers++;
            if (allowEquipmentFallback) {
                const fallbackCaps = computeVolunteerResourceCapacities(volunteer, {
                    allowEquipmentFallback: true,
                });
                for (const [resource, amount] of Object.entries(fallbackCaps)) {
                    capacityMap.set(
                        resource,
                        (capacityMap.get(resource) || 0) + amount
                    );
                }
            }
        }
    }

    const shortages = [];
    for (const req of requiredResources) {
        const resource = normalizeResourceName(req.resource);
        if (!resource) continue;

        const required = Math.max(0, Number(req.quantity) || 0);
        const fulfilled = Math.max(0, fulfilledMap.get(resource) || 0);
        const remaining = Math.max(0, required - fulfilled);
        const availableCapacity = Math.max(0, capacityMap.get(resource) || 0);
        const shortage = Math.max(0, remaining - availableCapacity);

        shortages.push({
            resource,
            required,
            fulfilled,
            remaining,
            availableCapacity,
            shortage,
            unit: req.unit || RESOURCE_UNITS[resource] || 'units',
        });
    }

    return {
        shortages,
        capacityStats: {
            eligibleVolunteerCount,
            verifiedCapacityVolunteers,
            unknownCapacityVolunteers,
        },
    };
};

export const evaluateIncidentResources = ({
    incident,
    urgentNeeds = [],
    availableVolunteers = [],
    fulfilledByResource = {},
} = {}) => {
    const { requiredResources, requiredEquipment, requiredSkills } =
        deriveIncidentRequirements({ incident, urgentNeeds });

    const { shortages, capacityStats } = calculateResourceGaps({
        orgId: incident?.orgId || null,
        requiredResources,
        fulfilledResources: incident?.fulfilledResources || [],
        fulfilledByResource,
        availableResources: incident?.availableResources || [],
        availableVolunteers,
        rescuedCount: incident?.rescuedCount || 0,
    });

    return {
        requiredResources,
        requiredEquipment,
        requiredSkills,
        resourceShortages: shortages,
        capacityStats,
    };
};
