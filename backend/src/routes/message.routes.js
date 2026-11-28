import { Router } from 'express';
import {
    chatWithSessionAssistant,
    getMessage,
    getPublicOrgContext,
    getSessionStatus,
    listPublicOrganizations,
    submitMessage,
} from '../controller/message.controller.js';

const router = Router();

router.get('/org-context', getPublicOrgContext);
router.get('/organizations', listPublicOrganizations);
router.get('/session/:sessionId/status', getSessionStatus);
router.post('/session/:sessionId/chat', chatWithSessionAssistant);
router.post('/', submitMessage);
router.get('/', getMessage);

export default router;
