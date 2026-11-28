import { generateAIResponse } from '../../config/nvidia.config.js';
import { emergencySystemPrompt } from './emergencyPrompt.ai.js';
import { emergencySchema } from './emergencySchema.ai.js';

const VALID_CATEGORIES = new Set([
    'flood',
    'fire',
    'medical',
    'earthquake',
    'cyclone',
    'landslide',
    'accident',
    'other',
]);

const VALID_URGENCIES = new Set(['critical', 'high', 'medium', 'low']);

const normalizeParsedEmergency = (raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
    const obj = { ...raw };

    if (typeof obj.category === 'string') {
        const cat = obj.category.trim().toLowerCase();
        obj.category = VALID_CATEGORIES.has(cat) ? cat : 'other';
    }

    if (typeof obj.urgency === 'string') {
        const urg = obj.urgency.trim().toLowerCase();
        if (VALID_URGENCIES.has(urg)) {
            obj.urgency = urg;
        } else if (urg === 'urgent' || urg === 'severe') {
            obj.urgency = 'high';
        } else if (urg === 'moderate') {
            obj.urgency = 'medium';
        } else {
            obj.urgency = 'high';
        }
    }

    if (Array.isArray(obj.urgent_needs)) {
        obj.urgent_needs = obj.urgent_needs.filter(
            (s) => typeof s === 'string' && s.trim().length > 0
        );
    }

    if (typeof obj.additional_info === 'string' && !obj.additional_info.trim()) {
        obj.additional_info = null;
    }

    if (obj.location && typeof obj.location === 'object' && !Array.isArray(obj.location)) {
        const loc = { ...obj.location };
        if (typeof loc.mentioned === 'string' && !loc.mentioned.trim()) {
            loc.mentioned = null;
        }
        if (loc.mentioned === null && loc.is_specific === true) {
            if (typeof loc.latitude === 'number' && typeof loc.longitude === 'number') {
                loc.mentioned = `${loc.latitude}, ${loc.longitude}`;
            } else {
                loc.is_specific = false;
            }
        }
        obj.location = loc;
    }

    return obj;
};

export const parseAndValidateEmergencyResponse = (response) => {
    if (response === null || response === undefined) {
        throw new Error('AI returned an empty response');
    }

    let parsedResponse = response;

    if (typeof response === 'string') {
        const cleanedResponse = response
            .replace(/^```json\s*/i, '')
            .replace(/^```\s*/i, '')
            .replace(/\s*```$/, '')
            .trim();

        if (!cleanedResponse) {
            throw new Error('AI returned an empty response');
        }

        try {
            parsedResponse = JSON.parse(cleanedResponse);
        } catch (parseError) {
            console.error('AI JSON parse error:', parseError.message);
            throw new Error('AI returned invalid JSON');
        }
    }

    if (
        typeof parsedResponse !== 'object' ||
        parsedResponse === null ||
        Array.isArray(parsedResponse)
    ) {
        throw new Error('AI returned a malformed response structure');
    }

    const validation = emergencySchema.safeParse(
        normalizeParsedEmergency(parsedResponse)
    );

    if (!validation.success) {
        console.error('AI validation errors:', validation.error.issues);
        throw new Error('AI returned an invalid emergency structure');
    }

    return validation.data;
};

export const extractEmergencyInfo = async (message) => {
    if (!message || typeof message !== 'string' || !message.trim()) {
        throw new Error('Emergency message is required');
    }

    try {
        const response = await generateAIResponse([
            {
                role: 'system',
                content: emergencySystemPrompt,
            },
            {
                role: 'user',
                content: message.trim(),
            },
        ]);

        return parseAndValidateEmergencyResponse(response);
    } catch (error) {
        console.error('Emergency extraction failed:', error.message);
        throw error;
    }
};
