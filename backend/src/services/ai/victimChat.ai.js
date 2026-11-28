import { generateAIResponse } from '../../config/nvidia.config.js';

const haversineMeters = (a, b) => {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length < 2 || b.length < 2) return null;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371000;
    const dLat = toRad(b[1] - a[1]);
    const dLon = toRad(b[0] - a[0]);
    const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

const cleanName = (name) =>
    typeof name === 'string' && name.trim()
        ? name.replace(/\s*\(Simulated\)\s*/gi, '').trim()
        : null;

const buildFallbackReply = ({
    isDemo,
    volunteerName,
    assignmentStatus,
    etaMinutes,
    distanceText,
    incidentStatus,
}) => {
    const simNote = isDemo ? ' (demo simulation)' : '';
    if (incidentStatus === 'resolved' || assignmentStatus === 'completed') {
        return `Your request has been marked as completed${simNote}. Stay in a safe spot and let me know here if you still need any help.`;
    }
    if (volunteerName && (assignmentStatus === 'accepted' || assignmentStatus === 'in_progress')) {
        const travelInfo = etaMinutes
            ? ` and should reach you in about ${etaMinutes} min${distanceText ? ` (${distanceText} away)` : ''}`
            : distanceText
              ? ` (${distanceText} away)`
              : '';
        return `${volunteerName} is on the way to help you${travelInfo}${simNote}. You can watch their live location on the map above—stay somewhere safe until they arrive.`;
    }
    if (volunteerName && assignmentStatus === 'pending') {
        return `${volunteerName} has been matched to your alert${simNote} and is reviewing your location right now. Stay calm and keep your phone nearby.`;
    }
    return `We have your emergency details${simNote} and our coordinator is arranging help for you right now. Stay in a safe place if possible, and tell me here if anything changes.`;
};

export const generateVictimChatReply = async ({
    organization = null,
    incident = null,
    assignment = null,
    volunteer = null,
    messageText,
    history = [],
}) => {
    const isDemo = Boolean(organization?.isDemo);
    const volunteerName = cleanName(volunteer?.name);
    const assignmentStatus = assignment?.status || null;
    const incidentStatus = incident?.status || null;

    const incCoords = incident?.location?.coordinates;
    const volCoords = volunteer?.location?.coordinates;
    const distM = haversineMeters(volCoords, incCoords);
    const etaMinutes =
        typeof distM === 'number' && distM > 0
            ? Math.max(1, Math.round(distM / 400))
            : null;
    const distanceText =
        typeof distM === 'number'
            ? distM >= 1000
                ? `${(distM / 1000).toFixed(1)} km`
                : `${Math.round(distM)} m`
            : null;

    const contextLines = [
        `Organization: ${organization?.name || 'Relief Desk'} (${isDemo ? 'DEMO SIMULATION MODE - always be honest if asked, never claim a physical rescue already happened' : 'LIVE DISPATCH'})`,
        incident
            ? `Emergency: category=${incident.category || 'other'}, urgency=${incident.urgency || 'medium'}, status=${incident.status}, reviewStatus=${incident.reviewStatus}, location="${incident.locationText || 'Shared GPS'}", summary="${incident.summary || ''}"`
            : 'Emergency: Report received and waiting for coordinator review.',
        assignment && volunteerName
            ? `Assigned responder: ${volunteerName}, status=${assignment.status}${distanceText ? `, distance=${distanceText}` : ''}${etaMinutes ? `, approx_eta=${etaMinutes} min` : ''}`
            : 'Assigned responder: Not assigned yet (coordinator is reviewing).',
    ];

    const systemPrompt = [
        'You are Relief Desk Support AI, speaking directly with someone in a stressful emergency.',
        'Be warm, calm, reassuring, clear, and concise (2 to 4 short sentences max).',
        'Never use technical words (never mention Socket.IO, API, database, MongoDB, GeoJSON, triage, queue, or JSON).',
        'Answer based ONLY on the live context below. Never invent responder names, ETAs, or say help has arrived unless status says completed/resolved.',
        'If a responder has accepted or is in_progress, mention their name, approximate ETA/distance if available, and tell the person they can view the live location on the map above.',
        'If helpful, include one simple, safe practical waiting tip (e.g., stay away from rising water or hazards, keep your phone handy, call local emergency services if life-threatening).',
        '',
        'LIVE DISPATCH CONTEXT:',
        ...contextLines,
    ].join('\n');

    const safeHistory = Array.isArray(history)
        ? history
              .filter(
                  (m) =>
                      m &&
                      (m.role === 'user' || m.role === 'assistant') &&
                      typeof m.content === 'string' &&
                      m.content.trim()
              )
              .slice(-6)
              .map((m) => ({
                  role: m.role,
                  content: m.content.trim().slice(0, 600),
              }))
        : [];

    try {
        const reply = await generateAIResponse([
            { role: 'system', content: systemPrompt },
            ...safeHistory,
            { role: 'user', content: messageText.trim() },
        ]);
        return {
            reply: reply.trim(),
            simulated: isDemo,
            volunteerName,
            etaMinutes,
            timestamp: new Date().toISOString(),
        };
    } catch (error) {
        console.error('Victim AI chat fallback triggered:', error.message);
        return {
            reply: buildFallbackReply({
                isDemo,
                volunteerName,
                assignmentStatus,
                etaMinutes,
                distanceText,
                incidentStatus,
            }),
            simulated: isDemo,
            volunteerName,
            etaMinutes,
            timestamp: new Date().toISOString(),
        };
    }
};
