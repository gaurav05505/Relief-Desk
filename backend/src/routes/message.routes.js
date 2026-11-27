import { Router } from 'express';
import { submitMessage, getMessage } from '../controller/message.controller.js';

const router = Router();

router.post('/', submitMessage);
router.get('/', getMessage);

export default router;
