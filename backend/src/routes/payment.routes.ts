import { Router } from 'express';
import * as paymentController from '../controllers/payment.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { validateQuery } from '../middleware/validate.middleware.js';
import { paymentHistoryQuerySchema } from '../validators/payment.validator.js';

const router = Router();

router.use(requireAuth);
router.get('/history', validateQuery(paymentHistoryQuerySchema), paymentController.listPaymentHistory);

export default router;
