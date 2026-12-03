import { Router } from 'express';
import * as paymentController from '../controllers/payment.controller.js';
import * as reminderController from '../controllers/reminder.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { validateBody, validateQuery } from '../middleware/validate.middleware.js';
import { markPaidSchema } from '../validators/payment.validator.js';
import {
  createReminderSchema,
  listRemindersQuerySchema,
  updateReminderSchema,
  updateStatusSchema,
} from '../validators/reminder.validator.js';

const router = Router();

router.use(requireAuth);

router.post('/', validateBody(createReminderSchema), reminderController.createReminder);
router.get('/', validateQuery(listRemindersQuerySchema), reminderController.listReminders);
router.get('/:id', reminderController.getReminder);
router.put('/:id', validateBody(updateReminderSchema), reminderController.updateReminder);
router.delete('/:id', reminderController.deleteReminder);
router.patch(
  '/:id/status',
  validateBody(updateStatusSchema),
  reminderController.updateReminderStatus
);
router.patch('/:id/pay', validateBody(markPaidSchema), paymentController.markPaid);
router.get('/:id/history', paymentController.getReminderHistory);

export default router;
