import axios from 'axios';

const apiKey = process.env.NVIDIA_API_KEY;
const baseURL = process.env.NVIDIA_BASE_URL;
const model = process.env.NVIDIA_MODEL;

if (!apiKey) {
    throw new Error('NVIDIA_API_KEY is missing from environment variables');
}

if (!baseURL) {
    throw new Error('NVIDIA_BASE_URL is missing from environment variables');
}

if (!model) {
    throw new Error('NVIDIA_MODEL is missing from environment variables');
}

const nvidia = axios.create({
    baseURL,
    headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
    },
    timeout: 60000,
});

export const generateAIResponse = async (messages) => {
    try {
        const response = await nvidia.post('/chat/completions', {
            model,
            messages,
            temperature: 0.2,
            max_tokens: 2048,
            stream: false,
        });

        const content = response?.data?.choices?.[0]?.message?.content;

        if (typeof content !== 'string' || !content.trim()) {
            throw new Error('NVIDIA API returned an empty or malformed response');
        }

        return content;
    } catch (error) {
        if (error.response) {
            console.error(
                `NVIDIA API Error (${error.response.status}):`,
                error.response.data || error.message
            );
            throw new Error(`NVIDIA API request failed with status ${error.response.status}`);
        }

        console.error('NVIDIA API Error:', error.message);
        throw new Error(error.message || 'AI processing failed');
    }
};
