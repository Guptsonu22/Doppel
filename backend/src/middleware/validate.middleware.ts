import type { NextFunction, Request, Response } from 'express';
import { z, ZodError, ZodSchema } from 'zod';
import { AppError } from '../utils/AppError.js';

const FIELD_ERROR_CODE_MAP: Record<string, string> = {
  dueDay: 'INVALID_DUE_DAY',
  reminderTime: 'INVALID_REMINDER_TIME',
  timezone: 'INVALID_TIMEZONE',
  amount: 'INVALID_AMOUNT',
  amountPaid: 'INVALID_AMOUNT',
  category: 'INVALID_CATEGORY',
  currency: 'INVALID_CURRENCY',
  frequency: 'INVALID_FREQUENCY',
  occurrenceKey: 'INVALID_OCCURRENCE_KEY',
  email: 'INVALID_EMAIL',
  password: 'INVALID_PASSWORD',
  title: 'INVALID_TITLE',
};

function mapZodError(err: ZodError): AppError {
  const firstIssue = err.issues[0];
  const fieldName = firstIssue?.path?.[0]?.toString() ?? '';
  const code = FIELD_ERROR_CODE_MAP[fieldName] ?? 'VALIDATION_ERROR';
  const message = firstIssue?.message ?? 'Validation failed';
  return new AppError(message, 400, code, z.flattenError(err).fieldErrors);
}

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(mapZodError(result.error));
      return;
    }
    req.body = result.data;
    next();
  };
}

export function validateQuery<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      next(mapZodError(result.error));
      return;
    }
    (req as Request & { validatedQuery: T }).validatedQuery = result.data;
    next();
  };
}
