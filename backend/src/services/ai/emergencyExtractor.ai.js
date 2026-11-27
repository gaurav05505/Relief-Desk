import { generateAIResponse } from '../../config/nvidia.config.js';
import { emergencySystemPrompt } from './emergencyPrompt.ai.js';
import { emergencySchema } from './emergencySchema.ai.js';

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

    const validation = emergencySchema.safeParse(parsedResponse);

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
