import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const { extractEmergencyInfo } = await import(
    '../services/ai/emergencyExtractor.ai.js'
);
const { resolveIncidentLocation } = await import(
    '../services/location/geocodeLocation.service.js'
);

const orgContext = {
    region: 'Noida',
    mapCenter: { coordinates: [77.391, 28.5355] },
};

const testCases = [
    {
        label: 'Specific location via AI + Nominatim',
        message: 'A fire has broken out in our apartment building in Sector 62, Noida. Two people are trapped.',
    },
    {
        label: 'Vague location (must skip geocoding & flag review)',
        message: 'My father is unconscious and needs an ambulance immediately. We are near the railway station.',
    },
    {
        label: 'Missing location (must flag review)',
        message: 'Our village is flooded. Several families need food and water.',
    },
];

const run = async () => {
    for (const testCase of testCases) {
        console.log(`\n=== ${testCase.label} ===`);
        console.log('MESSAGE:', testCase.message);

        const extracted = await extractEmergencyInfo(testCase.message);
        const resolved = await resolveIncidentLocation({
            extractedLocation: extracted.location,
            organization: orgContext,
        });

        console.log('AI LOCATION:', JSON.stringify(extracted.location));
        console.log('RESOLVED LOCATION:', JSON.stringify(resolved, null, 2));
    }

    console.log('\n=== Explicit Coordinates ===');
    const explicitResolved = await resolveIncidentLocation({
        extractedLocation: {
            mentioned: 'Connaught Place, New Delhi',
            is_specific: true,
            latitude: 28.6315,
            longitude: 77.2167,
            location_confidence: 'high',
        },
        organization: orgContext,
    });
    console.log('RESOLVED LOCATION:', JSON.stringify(explicitResolved, null, 2));
};

run().catch((err) => {
    console.error('Location test failed:', err.message);
    process.exit(1);
});
