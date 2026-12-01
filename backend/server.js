import 'dotenv/config';
import http from 'http';
import mongoose from 'mongoose';
import { validateEnvironment } from './src/config/env.config.js';
import { connectDb } from './src/db/database.db.js';
import app from './src/app.js';
import redisConnection from './src/config/redis.config.js';
import emergencyQueue from './src/queues/emergency.queue.js';
import notificationQueue from './src/queues/notification.queue.js';
import { createEmergencyWorker } from './src/worker/emergency.worker.js';
import { createNotificationWorker } from './src/worker/notification.worker.js';
import { processEmergencyMessage } from './src/services/emergency/processEmergencyMessage.emergency.js';
import {
    closeSocketServer,
    initSocketServer,
} from './src/realtime/socket.js';

const port = process.env.PORT || 5000;

let server;
let emergencyWorker;
let notificationWorker;
let isShuttingDown = false;

const shutdown = async (signal) => {
    if (isShuttingDown) {
        return;
    }
    isShuttingDown = true;

    console.log(`[Server] Received ${signal}. Shutting down gracefully...`);

    try {
        await closeSocketServer();
        console.log('[Socket.IO] Server closed');

        if (server) {
            await new Promise((resolve, reject) => {
                server.close((err) => (err ? reject(err) : resolve()));
            });
            console.log('[Server] HTTP server closed');
        }

        if (emergencyWorker) {
            await emergencyWorker.close();
            console.log('[Worker] Emergency worker closed');
        }

        if (notificationWorker) {
            await notificationWorker.close();
            console.log('[Notification Worker] Closed');
        }

        await emergencyQueue.close();
        console.log('[Queue] Emergency queue closed');

        await notificationQueue.close();
        console.log('[Notification Queue] Closed');

        if (redisConnection.status !== 'end') {
            await redisConnection.quit();
            console.log('[Redis] Connection quit cleanly');
        }

        if (mongoose.connection.readyState !== 0) {
            await mongoose.connection.close();
            console.log('[MongoDB] Connection closed');
        }

        process.exit(0);
    } catch (error) {
        console.error('[Server] Error during graceful shutdown:', error);
        process.exit(1);
    }
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

const startServer = async () => {
    try {
        validateEnvironment();
        await connectDb();

        if (!emergencyWorker) {
            emergencyWorker = createEmergencyWorker(processEmergencyMessage);
        }

        if (!notificationWorker) {
            notificationWorker = createNotificationWorker();
        }

        const httpServer = http.createServer(app);
        initSocketServer(httpServer);

        server = httpServer.listen(port, () => {
            console.log(`http://localhost:${port}`);
        });
    } catch (error) {
        console.error('Failed to start server:', error);
        process.exit(1);
    }
};

startServer();
