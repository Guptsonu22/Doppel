import { z } from 'zod';
import {
  NOTIFICATION_CHANNELS,
  REMINDER_CATEGORIES,
  REMINDER_FREQUENCIES,
  REMINDER_STATUSES,
} from '../models/Reminder.js';
import { isValidIanaTimezone } from '../utils/dateCalc.js';

const nullableTrimmedString = (max: number) =>
  z.preprocess(
    (val) => {
      if (val === undefined || val === null) return null;
      if (typeof val === 'string') {
        const trimmed = val.trim();
        return trimmed === '' ? null : trimmed;
      }
      return val;
    },
    z.string().max(max).nullable()
  );

const nullablePositiveAmount = z.preprocess(
  (val) => {
    if (val === undefined || val === null || val === '') return null;
    if (typeof val === 'string') {
      const parsed = Number(val);
      return Number.isNaN(parsed) ? val : parsed;
    }
    return val;
  },
  z
    .number({ invalid_type_error: 'Amount must be a valid positive number or null' })
    .finite('Amount must be a finite number')
    .positive('Amount must be greater than zero')
    .max(100_000_000, 'Amount exceeds maximum supported limit')
    .nullable()
);

export const createReminderSchema = z.object({
  title: z
    .string({ required_error: 'Title is required' })
    .trim()
    .min(1, 'Title is required')
    .max(150, 'Title must be at most 150 characters'),
  category: z.enum(REMINDER_CATEGORIES, {
    errorMap: () => ({
      message: `Category must be one of: ${REMINDER_CATEGORIES.join(', ')}`,
    }),
  }),
  personName: nullableTrimmedString(100).optional().default(null),
  description: nullableTrimmedString(500).optional().default(null),
  amount: nullablePositiveAmount.optional().default(null),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO code (e.g. INR, USD)')
    .default('INR'),
  dueDay: z
    .number({
      required_error: 'Due day is required',
      invalid_type_error: 'Due day must be between 1 and 31',
    })
    .int('Due day must be an integer between 1 and 31')
    .min(1, 'Due day must be between 1 and 31')
    .max(31, 'Due day must be between 1 and 31'),
  reminderTime: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Reminder time must be in valid HH:mm format')
    .default('09:00'),
  timezone: z
    .string()
    .trim()
    .default('Asia/Kolkata')
    .refine(isValidIanaTimezone, 'Timezone must be a valid IANA timezone'),
  frequency: z
    .enum(REMINDER_FREQUENCIES, {
      errorMap: () => ({ message: 'Frequency must be MONTHLY' }),
    })
    .default('MONTHLY'),
  notificationChannel: z
    .enum(NOTIFICATION_CHANNELS, {
      errorMap: () => ({
        message: `Notification channel must be one of: ${NOTIFICATION_CHANNELS.join(', ')}`,
      }),
    })
    .default('IN_APP'),
  status: z.enum(REMINDER_STATUSES).default('ACTIVE'),
});

export const updateReminderSchema = z
  .object({
    title: z.string().trim().min(1, 'Title cannot be empty').max(150).optional(),
    category: z
      .enum(REMINDER_CATEGORIES, {
        errorMap: () => ({
          message: `Category must be one of: ${REMINDER_CATEGORIES.join(', ')}`,
        }),
      })
      .optional(),
    personName: nullableTrimmedString(100).optional(),
    description: nullableTrimmedString(500).optional(),
    amount: nullablePositiveAmount.optional(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO code (e.g. INR, USD)')
      .optional(),
    dueDay: z
      .number({ invalid_type_error: 'Due day must be between 1 and 31' })
      .int('Due day must be an integer between 1 and 31')
      .min(1, 'Due day must be between 1 and 31')
      .max(31, 'Due day must be between 1 and 31')
      .optional(),
    reminderTime: z
      .string()
      .trim()
      .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Reminder time must be in valid HH:mm format')
      .optional(),
    timezone: z
      .string()
      .trim()
      .refine(isValidIanaTimezone, 'Timezone must be a valid IANA timezone')
      .optional(),
    frequency: z.enum(REMINDER_FREQUENCIES).optional(),
    notificationChannel: z.enum(NOTIFICATION_CHANNELS).optional(),
    status: z.enum(REMINDER_STATUSES).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const updateStatusSchema = z.object({
  status: z.enum(REMINDER_STATUSES, {
    errorMap: () => ({ message: 'Status must be ACTIVE or PAUSED' }),
  }),
});

export const listRemindersQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  category: z.enum(['ALL', ...REMINDER_CATEGORIES]).optional().default('ALL'),
  status: z.enum(['ALL', ...REMINDER_STATUSES]).optional().default('ALL'),
  paymentStatus: z.enum(['ALL', 'PAID', 'PENDING', 'OVERDUE']).optional().default('ALL'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  sortBy: z.enum(['nextRunAt', 'createdAt', 'amount', 'title']).optional().default('nextRunAt'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('asc'),
});
