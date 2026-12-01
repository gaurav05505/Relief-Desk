import mongoose from 'mongoose';

const DEFAULT_DEV_MONGODB_URI = 'mongodb://127.0.0.1:27017/RD';

export const resolveMongoUri = () => {
    const raw =
        typeof process.env.MONGODB_URI === 'string'
            ? process.env.MONGODB_URI.trim()
            : '';

    if (process.env.NODE_ENV === 'production') {
        if (!raw) {
            throw new Error(
                'MONGODB_URI is required when NODE_ENV=production'
            );
        }
        return raw;
    }

    return raw || DEFAULT_DEV_MONGODB_URI;
};

export async function connectDb() {
    try {
        const uri = resolveMongoUri();
        await mongoose.connect(uri);
        console.log('MongoDb connected', mongoose.connection.name);
    } catch (error) {
        console.error('MongoDb connection error ', error.message);
        throw error;
    }
}
