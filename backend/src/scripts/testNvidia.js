import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({
    path: path.resolve(__dirname, '../../.env'),
});

const { extractEmergencyInfo } = await import(
    '../services/ai/emergencyExtractor.ai.js'
);

const testMessages = [
    'There are 5 people trapped in a flooded building. One person is injured. We need a boat urgently.',

    'A fire has broken out in our apartment building in Sector 12, Noida. sakshi && Two people are trapped.',

    'My father is unconscious and needs an ambulance immediately. We are near the railway station.',

    'Our village is flooded. Several families need food, drinking water and shelter.',

    'Nobody is injured. Three people need food and drinking water.',
];

const test = async () => {
    for (const [index, message] of testMessages.entries()) {
        try {
            console.log(`\n========== TEST ${index + 1} ==========`);

            console.log('INPUT:', message);

            const result = await extractEmergencyInfo(message);

            console.log('AI OUTPUT:');
            console.log(JSON.stringify(result, null, 2));
        } catch (error) {
            console.error('TEST FAILED:', error.message);
        }
    }
};

test();
