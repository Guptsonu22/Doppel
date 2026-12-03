import { z } from 'zod';
import { PAYMENT_STATUSES } from '../models/PaymentOccurrence.js';

export const markPaidSchema = z.object({
  occurrenceKey: z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Occurrence key must be in YYYY-MM format')
    .optional(),
  amountPaid: z.preprocess(
    (val) => {
      if (val === undefined || val === null || val === '') return undefined;
      if (typeof val === 'string') {
        const parsed = Number(val);
        return Number.isNaN(parsed) ? val : parsed;
      }
      return val;
    },
    z
      .number({ invalid_type_error: 'Amount paid must be a valid positive number' })
      .finite('Amount paid must be finite')
      .positive('Amount paid must be greater than zero')
      .max(100_000_000)
      .optional()
  ),
  notes: z
    .string()
    .trim()
    .max(300, 'Notes must be at most 300 characters')
    .optional(),
});

export const paymentHistoryQuerySchema = z.object({
  occurrenceKey: z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Occurrence key must be in YYYY-MM format')
    .optional(),
  status: z.enum(['ALL', ...PAYMENT_STATUSES]).optional().default('ALL'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(15),
});
