import express from 'express';
import cors from 'cors';
import { corsOptions } from './config/cors.config.js';
import authRoutes from './routes/auth.routes.js';
import messageRoutes from './routes/message.routes.js';
import volunteerRoutes from './routes/volunteer.routes.js';
import assignmentRoutes from './routes/assignment.routes.js';
import incidentRoutes from './routes/incident.routes.js';
import resourceFulfillmentRoutes from './routes/resourceFulfillment.routes.js';
import notificationRoutes from './routes/notification.routes.js';
import auditLogRoutes from './routes/auditLog.routes.js';
import demoRoutes from './routes/demo.routes.js';
import { attachRequestContext } from './middleware/requestContext.middleware.js';
import { errorHandler } from './middleware/error.middleware.js';

const app = express();

app.set('trust proxy', 1);
app.use(cors(corsOptions));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(attachRequestContext);

app.get('/', (req, res) => {
    res.send('hello world');
});

app.use('/api/auth', authRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/volunteers', volunteerRoutes);
app.use('/api/assignments', assignmentRoutes);
app.use('/api/incidents/:incidentId/fulfillments', resourceFulfillmentRoutes);
app.use('/api/incidents', incidentRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/audit-logs', auditLogRoutes);
app.use('/api/demo', demoRoutes);

app.use(errorHandler);

export default app;