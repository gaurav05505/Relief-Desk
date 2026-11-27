import { z } from 'zod';
import { generateAIResponse } from '../../config/nvidia.config.js';

export const DUPLICATE_DETECTION_SYSTEM_PROMPT = `
You are the emergency incident deduplication engine for Relief Desk, a disaster response platform.

You will receive:
1. A NEW victim report (extracted emergency details + resolved location).
2. A list of NEARBY active incidents (within 600 metres, same organization) with their distance in metres.

Your task is to decide whether the NEW report describes:
- "DUPLICATE": Clearly the same emergency incident as one of the candidate incidents.
- "POSSIBLE_DUPLICATE": May be the same emergency as a candidate incident, but details are ambiguous and require coordinator review.
- "NEW_INCIDENT": A distinct/unrelated emergency, even though it is geographically nearby.

COMPARISON RULES:
1. Never classify two reports as DUPLICATE based on geographical proximity alone.
2. Compare all of these factors:
   - Disaster type / category (e.g., a fire and a medical heart attack 100m apart are NOT duplicates -> NEW_INCIDENT).
   - Problem similarity and rescue situation.
   - Location, building, floor, or landmark details.
   - People affected, trapped, and injured.
3. If the new report clearly describes the same event (e.g., same building/sector flood or same apartment fire with matching or complementary details), return "DUPLICATE" with that candidate's "incident_id".
4. If the disaster type matches and proximity is close, but landmarks/details conflict slightly or remain uncertain, return "POSSIBLE_DUPLICATE" with that candidate's "incident_id".
5. If it is clearly a separate emergency, return "NEW_INCIDENT" with "matched_incident_id": null.
6. Return ONLY valid JSON matching the exact schema below. Never include Markdown or explanations.

EXPECTED JSON STRUCTURE:
{
  "decision": "DUPLICATE",
  "matched_incident_id": "65f000000000000000000001",
  "confidence": 0.92,
  "reason": "Both reports describe people trapped in the same flooded building in Sector 62, Noida."
}
`;

export const createDuplicateDetectionSchema = (candidateIds = []) =>
    z
        .object({
            decision: z.enum(['DUPLICATE', 'POSSIBLE_DUPLICATE', 'NEW_INCIDENT']),
            matched_incident_id: z.string().trim().min(1).nullable(),
            confidence: z.number().min(0).max(1),
            reason: z.string().trim().min(1),
        })
        .strict()
        .refine(
            (val) => {
                if (val.decision === 'NEW_INCIDENT') {
                    return val.matched_incident_id === null;
                }
                return (
                    val.matched_incident_id !== null &&
                    candidateIds.includes(val.matched_incident_id)
                );
            },
            {
                message:
                    'matched_incident_id must be null for NEW_INCIDENT and must match a valid candidate incident ID otherwise',
                path: ['matched_incident_id'],
            }
        );

export const parseDuplicateDetectionResponse = (response, candidateIds = []) => {
    if (response === null || response === undefined) {
        throw new Error('AI duplicate detector returned an empty response');
    }

    let parsed = response;
    if (typeof response === 'string') {
        const cleaned = response
            .replace(/^```json\s*/i, '')
            .replace(/^```\s*/i, '')
            .replace(/\s*```$/, '')
            .trim();

        if (!cleaned) {
            throw new Error('AI duplicate detector returned an empty response');
        }

        try {
            parsed = JSON.parse(cleaned);
        } catch (err) {
            console.error('Duplicate detector JSON parse error:', err.message);
            throw new Error('AI duplicate detector returned invalid JSON');
        }
    }

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('AI duplicate detector returned a malformed structure');
    }

    const schema = createDuplicateDetectionSchema(candidateIds);
    const validation = schema.safeParse(parsed);

    if (!validation.success) {
        console.error(
            'Duplicate detector validation errors:',
            validation.error.issues
        );
        throw new Error('AI duplicate detector returned invalid structure');
    }

    return validation.data;
};

export const detectDuplicateIncident = async ({
    newReport,
    locationResult,
    candidates = [],
    aiFn = generateAIResponse,
} = {}) => {
    if (!Array.isArray(candidates) || candidates.length === 0) {
        return {
            decision: 'NEW_INCIDENT',
            matched_incident_id: null,
            confidence: 1,
            reason: 'No nearby active incidents within search radius',
        };
    }

    const candidateSummaries = candidates.map((inc) => ({
        incident_id: inc._id.toString(),
        distance_meters:
            typeof inc.distanceMeters === 'number'
                ? Math.round(inc.distanceMeters)
                : null,
        type: inc.type,
        urgency: inc.urgency,
        description: inc.description || inc.summary,
        summary: inc.summary,
        location_text: inc.locationText,
        additional_info: inc.additionalInfo || [],
        affected_reported: inc.affectedCount?.reported ?? inc.peopleCount ?? 0,
        trapped_reported: inc.trappedCount?.reported ?? 0,
        injured_reported: inc.injuredCount?.reported ?? 0,
        required_resources: (inc.requiredResources || []).map((r) => r.resource),
        report_count: inc.reportCount || 1,
    }));

    const candidateIds = candidateSummaries.map((c) => c.incident_id);

    const userPayload = {
        new_report: {
            category: newReport.category,
            situation: newReport.situation,
            summary: newReport.summary,
            urgency: newReport.urgency,
            number_of_people: newReport.number_of_people,
            trapped: newReport.trapped ?? null,
            injuries: newReport.injuries,
            urgent_needs: newReport.urgent_needs || [],
            location_text: locationResult?.locationText || newReport.location?.mentioned || null,
            additional_info: newReport.additional_info ?? null,
        },
        nearby_candidates: candidateSummaries,
    };

    const rawResponse = await aiFn([
        {
            role: 'system',
            content: DUPLICATE_DETECTION_SYSTEM_PROMPT,
        },
        {
            role: 'user',
            content: JSON.stringify(userPayload, null, 2),
        },
    ]);

    return parseDuplicateDetectionResponse(rawResponse, candidateIds);
};
