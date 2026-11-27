import mongoose from 'mongoose';
import Assignment from '../../models/Assignment.model.js';
import AuditLog, {
    AUDIT_ACTION_VALUES,
    AUDIT_ACTOR_ROLES,
    AUDIT_ACTOR_TYPES,
    AUDIT_ENTITY_TYPES,
    AUDIT_SOURCES,
} from '../../models/AuditLog.model.js';
import Incident from '../../models/Incident.model.js';
import ResourceFulfillment from '../../models/ResourceFulfillment.model.js';
import Volunteer from '../../models/Volunteer.model.js';

export class AuditError extends Error {
    constructor(message, statusCode = 400) {
        super(message);
        this.name = 'AuditError';
        this.statusCode = statusCode;
    }
}

const SENSITIVE_KEY_PATTERN =
    /password|passwordhash|token|invitetoken|tokenhash|jwt|secret|authorization|cookie|rawtext|audiourl|extracteddata|victimmessage|phone/i;

const sanitizeValue = (value, depth = 0) => {
    if (value === null || value === undefined) {
        return value ?? null;
    }
    if (depth > 4) {
        return undefined;
    }
    if (typeof value === 'string') {
        return value
            .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
            .replace(/mongodb(\+srv)?:\/\/\S+/gi, '[REDACTED_URI]')
            .replace(/redis(s)?:\/\/\S+/gi, '[REDACTED_URI]')
            .slice(0, 500);
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
        return value;
    }
    if (value instanceof Date) {
        return value.toISOString();
    }
    if (value instanceof mongoose.Types.ObjectId) {
        return value.toString();
    }
    if (Array.isArray(value)) {
        return value
            .slice(0, 30)
            .map((item) => sanitizeValue(item, depth + 1))
            .filter((item) => item !== undefined);
    }
    if (typeof value === 'object') {
        const plain =
            typeof value.toObject === 'function' ? value.toObject() : value;
        const out = {};
        for (const [key, val] of Object.entries(plain)) {
            if (SENSITIVE_KEY_PATTERN.test(key)) {
                continue;
            }
            const cleaned = sanitizeValue(val, depth + 1);
            if (cleaned !== undefined) {
                out[key] = cleaned;
            }
        }
        return out;
    }
    return undefined;
};

export const sanitizeAuditData = (input) => {
    if (input === null || input === undefined) {
        return null;
    }
    if (typeof input !== 'object' || Array.isArray(input)) {
        return sanitizeValue(input, 0);
    }
    return sanitizeValue(input, 0);
};

export const sanitizeAuditText = (text, maxLength = 1000) => {
    if (!text || typeof text !== 'string') {
        return '';
    }
    return text
        .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
        .replace(/mongodb(\+srv)?:\/\/\S+/gi, '[REDACTED_URI]')
        .replace(/redis(s)?:\/\/\S+/gi, '[REDACTED_URI]')
        .trim()
        .slice(0, maxLength);
};

const isTransactionUnsupportedError = (error) =>
    error?.code === 20 ||
    /Transaction numbers are only allowed|does not support retryable writes/i.test(
        error?.message || ''
    );

export const runWithOptionalTransaction = async (fn) => {
    const session = await mongoose.startSession();
    try {
        session.startTransaction();
        const result = await fn(session);
        await session.commitTransaction();
        return { result, transactional: true };
    } catch (error) {
        if (session.inTransaction()) {
            await session.abortTransaction();
        }
        if (!isTransactionUnsupportedError(error)) {
            throw error;
        }
    } finally {
        await session.endSession();
    }

    const result = await fn(null);
    return { result, transactional: false };
};

const assertValidAuditPayload = ({
    orgId,
    actorId,
    actorRole,
    actorType,
    action,
    entityType,
    entityId,
    description,
    source,
}) => {
    if (orgId !== null && orgId !== undefined && !mongoose.isValidObjectId(orgId)) {
        throw new AuditError('Invalid orgId for audit log', 400);
    }
    if (
        actorId !== null &&
        actorId !== undefined &&
        !mongoose.isValidObjectId(actorId)
    ) {
        throw new AuditError('Invalid actorId for audit log', 400);
    }
    if (!AUDIT_ACTOR_ROLES.includes(actorRole)) {
        throw new AuditError(`Invalid actorRole: ${actorRole}`, 400);
    }
    if (!AUDIT_ACTOR_TYPES.includes(actorType)) {
        throw new AuditError(`Invalid actorType: ${actorType}`, 400);
    }
    if (actorType === 'system' && actorId) {
        throw new AuditError('System audit events cannot impersonate a user actorId', 400);
    }
    if (!AUDIT_ACTION_VALUES.includes(action)) {
        throw new AuditError(`Unsupported audit action: ${action}`, 400);
    }
    if (!AUDIT_ENTITY_TYPES.includes(entityType)) {
        throw new AuditError(`Unsupported audit entityType: ${entityType}`, 400);
    }
    if (
        entityId !== null &&
        entityId !== undefined &&
        !mongoose.isValidObjectId(entityId)
    ) {
        throw new AuditError('Invalid entityId for audit log', 400);
    }
    if (!AUDIT_SOURCES.includes(source)) {
        throw new AuditError(`Invalid audit source: ${source}`, 400);
    }
    if (typeof description !== 'string' || !description.trim()) {
        throw new AuditError('Audit log description is required', 400);
    }
};

const buildAuditDoc = ({
    orgId = null,
    actorId = null,
    actorRole = 'system',
    actorType = actorId ? 'user' : 'system',
    action,
    entityType,
    entityId = null,
    description,
    changes = null,
    requestContext = {},
    source = requestContext?.source || 'api',
    metadata = {},
}) => {
    const resolvedActorType = actorType || (actorId ? 'user' : 'system');
    const resolvedActorRole =
        resolvedActorType === 'system' ? 'system' : actorRole;

    assertValidAuditPayload({
        orgId,
        actorId,
        actorRole: resolvedActorRole,
        actorType: resolvedActorType,
        action,
        entityType,
        entityId,
        description,
        source,
    });

    const beforeClean =
        changes?.before !== undefined ? sanitizeAuditData(changes.before) : null;
    const afterClean =
        changes?.after !== undefined ? sanitizeAuditData(changes.after) : null;

    return {
        orgId: orgId || null,
        actorId: resolvedActorType === 'system' ? null : actorId || null,
        actorRole: resolvedActorRole,
        actorType: resolvedActorType,
        action,
        entityType,
        entityId: entityId || null,
        description: sanitizeAuditText(description, 1000),
        changes: {
            before: beforeClean,
            after: afterClean,
        },
        requestId: requestContext?.requestId
            ? sanitizeAuditText(String(requestContext.requestId), 128)
            : null,
        source,
        ipAddress: requestContext?.ipAddress
            ? sanitizeAuditText(String(requestContext.ipAddress), 128)
            : null,
        userAgent: requestContext?.userAgent
            ? sanitizeAuditText(String(requestContext.userAgent), 500)
            : null,
        metadata: sanitizeAuditData(metadata) || {},
    };
};

const formatAuditLog = (doc) => {
    const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
    return {
        _id: obj._id,
        orgId: obj.orgId || null,
        actorId: obj.actorId || null,
        actorRole: obj.actorRole,
        actorType: obj.actorType,
        action: obj.action,
        entityType: obj.entityType,
        entityId: obj.entityId || null,
        description: obj.description,
        changes: {
            before: obj.changes?.before ?? null,
            after: obj.changes?.after ?? null,
        },
        requestId: obj.requestId || null,
        source: obj.source,
        ipAddress: obj.ipAddress || null,
        userAgent: obj.userAgent || null,
        metadata: obj.metadata || {},
        createdAt: obj.createdAt,
    };
};

/**
 * Persist an immutable audit record.
 * - critical=true (default): throws on persistence failure so accountability errors are never silently dropped.
 * - critical=false: logs failure loudly and returns null without failing best-effort flows.
 */
export const createAuditLog = async (
    params,
    { critical = true, session = null, model = AuditLog } = {}
) => {
    try {
        const doc = buildAuditDoc(params);
        const opts = session ? { session } : undefined;
        const created = opts
            ? (await model.create([doc], opts))[0]
            : await model.create(doc);

        return formatAuditLog(created);
    } catch (error) {
        console.error(
            `[AuditLog] Failed to persist ${critical ? 'CRITICAL' : 'non-critical'} audit log (${params?.action}):`,
            sanitizeAuditText(error?.message || 'Unknown error', 300)
        );
        if (critical) {
            throw error;
        }
        return null;
    }
};

export const createAuditLogs = async (
    items = [],
    { critical = true, session = null, model = AuditLog } = {}
) => {
    if (!Array.isArray(items) || items.length === 0) {
        return [];
    }

    try {
        const docs = items.map((item) => buildAuditDoc(item));
        const opts = session ? { session } : undefined;
        const created = opts
            ? await model.insertMany(docs, opts)
            : await model.insertMany(docs);
        return created.map(formatAuditLog);
    } catch (error) {
        console.error(
            `[AuditLog] Failed to persist bulk ${critical ? 'CRITICAL' : 'non-critical'} audit logs:`,
            sanitizeAuditText(error?.message || 'Unknown error', 300)
        );
        if (critical) {
            throw error;
        }
        return [];
    }
};

const assertAuthorizedOrgIds = (user) => {
    if (!user?._id || !mongoose.isValidObjectId(user._id)) {
        throw new AuditError('Authentication required', 401);
    }

    const rawOrgIds = Array.isArray(user.orgIds) ? user.orgIds : [];
    const orgIds = rawOrgIds
        .filter((id) => mongoose.isValidObjectId(id))
        .map((id) => new mongoose.Types.ObjectId(id.toString()));

    if (orgIds.length === 0) {
        throw new AuditError(
            'Forbidden: user is not associated with any organization',
            403
        );
    }

    return orgIds;
};

const hasOrgAccess = (orgIds, targetOrgId) =>
    Boolean(targetOrgId) &&
    orgIds.some((id) => id.toString() === targetOrgId.toString());

export const getAuditLogs = async ({ user, query = {} }) => {
    const orgIds = assertAuthorizedOrgIds(user);

    const filter = {
        orgId: { $in: orgIds },
    };

    if (query.action) {
        filter.action = query.action;
    }
    if (query.entityType) {
        filter.entityType = query.entityType;
    }
    if (query.entityId) {
        filter.entityId = new mongoose.Types.ObjectId(query.entityId);
    }
    if (query.actorId) {
        filter.actorId = new mongoose.Types.ObjectId(query.actorId);
    }
    if (query.source) {
        filter.source = query.source;
    }
    if (query.dateFrom || query.dateTo) {
        filter.createdAt = {};
        if (query.dateFrom) {
            filter.createdAt.$gte = new Date(query.dateFrom);
        }
        if (query.dateTo) {
            filter.createdAt.$lte = new Date(query.dateTo);
        }
    }

    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;
    const sortDir = query.sortOrder === 'asc' ? 1 : -1;

    const [total, items] = await Promise.all([
        AuditLog.countDocuments(filter),
        AuditLog.find(filter)
            .populate('actorId', 'name email role')
            .sort({ createdAt: sortDir, _id: sortDir })
            .skip(skip)
            .limit(limit)
            .lean(),
    ]);

    return {
        auditLogs: items.map(formatAuditLog),
        pagination: {
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
        },
    };
};

export const getAuditLogById = async ({ auditLogId, user }) => {
    const orgIds = assertAuthorizedOrgIds(user);

    if (!mongoose.isValidObjectId(auditLogId)) {
        throw new AuditError('Invalid audit log ID', 400);
    }

    const log = await AuditLog.findById(auditLogId)
        .populate('actorId', 'name email role')
        .lean();

    if (!log) {
        throw new AuditError('Audit log not found', 404);
    }

    if (!hasOrgAccess(orgIds, log.orgId)) {
        throw new AuditError(
            'Forbidden: audit log does not belong to your organization',
            403
        );
    }

    return formatAuditLog(log);
};

const ENTITY_MODEL_MAP = {
    incident: Incident,
    assignment: Assignment,
    volunteer: Volunteer,
    resource_fulfillment: ResourceFulfillment,
};

export const getEntityAuditHistory = async ({
    entityType,
    entityId,
    user,
    query = {},
}) => {
    const orgIds = assertAuthorizedOrgIds(user);

    if (!AUDIT_ENTITY_TYPES.includes(entityType)) {
        throw new AuditError(`Invalid entityType: ${entityType}`, 400);
    }
    if (!mongoose.isValidObjectId(entityId)) {
        throw new AuditError('Invalid entity ID', 400);
    }

    const EntityModel = ENTITY_MODEL_MAP[entityType];
    if (EntityModel) {
        const entity = await EntityModel.findById(entityId)
            .select('_id orgId')
            .lean();
        if (entity && !hasOrgAccess(orgIds, entity.orgId)) {
            throw new AuditError(
                'Forbidden: entity does not belong to your organization',
                403
            );
        }
    }

    // Also deny if audit logs exist for this entityId only in another organization
    const anyCrossOrgLog = await AuditLog.findOne({
        entityType,
        entityId,
        orgId: { $nin: orgIds },
    })
        .select('_id')
        .lean();

    const ownOrgFilter = {
        orgId: { $in: orgIds },
        entityType,
        entityId: new mongoose.Types.ObjectId(entityId),
    };

    const page = query.page || 1;
    const limit = query.limit || 50;
    const skip = (page - 1) * limit;
    const sortDir = query.sortOrder === 'desc' ? -1 : 1;

    const [total, items] = await Promise.all([
        AuditLog.countDocuments(ownOrgFilter),
        AuditLog.find(ownOrgFilter)
            .populate('actorId', 'name email role')
            .sort({ createdAt: sortDir, _id: sortDir })
            .skip(skip)
            .limit(limit)
            .lean(),
    ]);

    if (total === 0 && anyCrossOrgLog) {
        throw new AuditError(
            'Forbidden: entity audit history does not belong to your organization',
            403
        );
    }

    return {
        auditLogs: items.map(formatAuditLog),
        pagination: {
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
        },
    };
};
