import { Router } from 'express';
import {
    getMessage,
    getPublicOrgContext,
    submitMessage,
} from '../controller/message.controller.js';

const router = Router();

router.get('/org-context', getPublicOrgContext);
router.post('/', submitMessage);
router.get('/', getMessage);

export default router;
