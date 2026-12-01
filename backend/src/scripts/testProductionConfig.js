import dotenv from 'dotenv';
import path from 'path';
import http from 'node:http';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const require = createRequire(import.meta.url);
const { io: ioClient } = require('../../../frontend/node_modules/socket.io-client/dist/socket.io.js');

const { validateEnvironment, parseClientUrls } = await import('../config/env.config.js');
const { isOriginAllowed } = await import('../config/cors.config.js');
const { resolveMongoUri } = await import('../db/database.db.js');
const {
    isDemoEnvironmentEnabled,
    ensureDemoOrganization,
    resetDemoOrganizationData,
} = await import('../services/demo/demoSeed.service.js');
const { default: app } = await import('../app.js');
const { initSocketServer, closeSocketServer } = await import('../realtime/socket.js');
const { default: redisConnection } = await import('../config/redis.config.js');
const { default: emergencyQueue } = await import('../queues/emergency.queue.js');
const { default: notificationQueue } = await import('../queues/notification.queue.js');

const snapshotEnv = { ...process.env };

const restoreEnv = () => {
    for (const key of Object.keys(process.env)) {
        if (!(key in snapshotEnv)) delete process.env[key];
    }
    Object.assign(process.env, snapshotEnv);
};

const rawWsHandshake = ({ port, origin }) =>
    new Promise((resolve) => {
        const req = http.request(
            {
                host: '127.0.0.1',
                port,
                path: '/socket.io/?EIO=4&transport=websocket',
                headers: {
                    Connection: 'Upgrade',
                    Upgrade: 'websocket',
                    'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
                    'Sec-WebSocket-Version': '13',
                    Origin: origin,
                },
            },
            (res) => resolve({ upgraded: false, status: res.statusCode })
        );
        req.on('upgrade', (_res, socket) => {
            socket.destroy();
            resolve({ upgraded: true, status: 101 });
        });
        req.on('error', () => resolve({ upgraded: false, status: 0 }));
        req.end();
    });

const run = async () => {
    try {
        // 1. Env validation in production
        process.env.NODE_ENV = 'production';
        process.env.PORT = '5000';
        delete process.env.MONGODB_URI;
        delete process.env.CLIENT_URL;
        assert.throws(
            () => validateEnvironment(),
            /MONGODB_URI.*CLIENT_URL|CLIENT_URL.*MONGODB_URI/
        );

        process.env.MONGODB_URI = 'mongodb+srv://example.mongodb.net/rd';
        process.env.CLIENT_URL = 'https://relief-desk.vercel.app, https://preview-relief.vercel.app/';
        validateEnvironment();
        assert.deepEqual(parseClientUrls(), [
            'https://relief-desk.vercel.app',
            'https://preview-relief.vercel.app',
        ]);

        // 2. MongoDB URI resolution (never fall back to localhost in production)
        delete process.env.MONGODB_URI;
        assert.throws(
            () => resolveMongoUri(),
            /MONGODB_URI is required when NODE_ENV=production/
        );
        process.env.MONGODB_URI = 'mongodb+srv://cluster.mongodb.net/prod';
        assert.equal(resolveMongoUri(), 'mongodb+srv://cluster.mongodb.net/prod');

        process.env.NODE_ENV = 'development';
        delete process.env.MONGODB_URI;
        assert.equal(resolveMongoUri(), 'mongodb://127.0.0.1:27017/RD');

        // 3. Production demo safety guard (even if ENABLE_DEMO_SIMULATION=true)
        process.env.NODE_ENV = 'production';
        process.env.ENABLE_DEMO_SIMULATION = 'true';
        assert.equal(isDemoEnvironmentEnabled(), false);
        await assert.rejects(() => ensureDemoOrganization(), /disabled in production/);
        await assert.rejects(() => resetDemoOrganizationData(), /disabled in production/);

        process.env.NODE_ENV = 'development';
        delete process.env.ENABLE_DEMO_SIMULATION;
        assert.equal(isDemoEnvironmentEnabled(), true);
        process.env.ENABLE_DEMO_SIMULATION = 'false';
        assert.equal(isDemoEnvironmentEnabled(), false);

        // 4. Express + Socket.IO CORS in production vs development
        process.env.NODE_ENV = 'production';
        process.env.CLIENT_URL = 'https://relief-desk.vercel.app,https://custom.example.com';

        assert.equal(isOriginAllowed('https://relief-desk.vercel.app'), true);
        assert.equal(isOriginAllowed('https://custom.example.com'), true);
        assert.equal(isOriginAllowed('http://localhost:5173'), false);
        assert.equal(isOriginAllowed('https://unauthorized.evil.com'), false);

        const server = http.createServer(app);
        initSocketServer(server);
        await new Promise((r) => server.listen(0, '127.0.0.1', r));
        const { port } = server.address();
        const baseUrl = `http://127.0.0.1:${port}`;

        try {
            // Express preflight allowed origin
            const allowedPreflight = await fetch(`${baseUrl}/api/messages/org-context`, {
                method: 'OPTIONS',
                headers: {
                    Origin: 'https://relief-desk.vercel.app',
                    'Access-Control-Request-Method': 'POST',
                    'Access-Control-Request-Headers': 'Authorization,Content-Type,x-org-id',
                },
            });
            assert.equal(allowedPreflight.status, 204);
            assert.equal(
                allowedPreflight.headers.get('access-control-allow-origin'),
                'https://relief-desk.vercel.app'
            );

            // Disallowed localhost origin in production
            const blockedLocalhost = await fetch(`${baseUrl}/`, {
                method: 'GET',
                headers: { Origin: 'http://localhost:5173' },
            });
            assert.equal(blockedLocalhost.status, 403);
            assert.equal(blockedLocalhost.headers.get('access-control-allow-origin'), null);

            // Development localhost allowed
            process.env.NODE_ENV = 'development';
            const devLocalhost = await fetch(`${baseUrl}/`, {
                method: 'GET',
                headers: { Origin: 'http://localhost:5173' },
            });
            assert.equal(devLocalhost.status, 200);
            assert.equal(
                devLocalhost.headers.get('access-control-allow-origin'),
                'http://localhost:5173'
            );

            // Socket.IO HTTP polling CORS + WebSocket Upgrade origin enforcement in production
            process.env.NODE_ENV = 'production';
            const sid = crypto.randomBytes(32).toString('hex');

            const rejectedPoll = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`, {
                headers: { Origin: 'https://unauthorized.evil.com' },
            });
            assert.ok(
                [400, 403].includes(rejectedPoll.status),
                `Expected rejected Socket.IO polling status 400 or 403, got ${rejectedPoll.status}`
            );
            assert.equal(rejectedPoll.headers.get('access-control-allow-origin'), null);

            const allowedPoll = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`, {
                headers: { Origin: 'https://relief-desk.vercel.app' },
            });
            assert.equal(allowedPoll.status, 200);
            assert.equal(
                allowedPoll.headers.get('access-control-allow-origin'),
                'https://relief-desk.vercel.app'
            );

            const wsEvil = await rawWsHandshake({
                port,
                origin: 'https://unauthorized.evil.com',
            });
            assert.equal(wsEvil.upgraded, false, 'Expected raw WebSocket upgrade from untrusted origin to be rejected');

            const wsLocalProd = await rawWsHandshake({
                port,
                origin: 'http://localhost:5173',
            });
            assert.equal(wsLocalProd.upgraded, false, 'Expected localhost WebSocket upgrade to be rejected in production');

            const wsTrusted = await rawWsHandshake({
                port,
                origin: 'https://relief-desk.vercel.app',
            });
            assert.equal(wsTrusted.upgraded, true, 'Expected trusted Vercel WebSocket upgrade to succeed');

            // Verify real socket.io-client WebSocket connection succeeds with trusted origin
            // and is rejected with untrusted origin (polling CORS verified via fetch above)
            const rejectedClient = await new Promise((resolve) => {
                const sock = ioClient(baseUrl, {
                    auth: { sessionId: sid },
                    extraHeaders: { Origin: 'https://unauthorized.evil.com' },
                    transports: ['websocket'],
                    reconnection: false,
                    forceNew: true,
                });
                sock.on('connect', () => {
                    sock.disconnect();
                    resolve({ rejected: false });
                });
                sock.on('connect_error', (err) => {
                    sock.disconnect();
                    resolve({ rejected: true, message: err?.message });
                });
            });
            assert.equal(rejectedClient.rejected, true, 'Expected Socket.IO client from untrusted origin to be rejected');

            const acceptedConnected = await new Promise((resolve) => {
                const sock = ioClient(baseUrl, {
                    auth: { sessionId: sid },
                    extraHeaders: { Origin: 'https://relief-desk.vercel.app' },
                    transports: ['websocket'],
                    reconnection: false,
                    forceNew: true,
                });
                sock.on('connect', () => {
                    sock.disconnect();
                    resolve({ ok: true });
                });
                sock.on('connect_error', (err) => {
                    sock.disconnect();
                    resolve({ ok: false, message: err?.message });
                });
            });
            assert.deepEqual(acceptedConnected, { ok: true }, 'Expected Socket.IO client connection to succeed');
        } finally {
            await closeSocketServer();
            server.closeAllConnections?.();
            server.close();
        }

        console.log('ALL PRODUCTION CONFIGURATION TESTS PASSED');
    } finally {
        await notificationQueue.close();
        await emergencyQueue.close();
        if (redisConnection.status !== 'end') await redisConnection.quit();
        restoreEnv();
    }
};

run().catch((err) => {
    console.error('PRODUCTION CONFIG TEST FAILED:', err);
    process.exit(1);
});
