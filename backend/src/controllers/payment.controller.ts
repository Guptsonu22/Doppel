import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import * as paymentService from '../services/payment.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

export async function markPaid(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const result = await paymentService.markReminderAsPaid(
      req.user!.id,
      id,
      req.body
    );
    sendSuccess(res, result, 'Payment recorded successfully', 200);
  } catch (err) {
    next(err);
  }
}

export async function getReminderHistory(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const result = await paymentService.getReminderHistory(req.user!.id, id);
    sendSuccess(res, result, 'Reminder payment history fetched successfully', 200);
  } catch (err) {
    next(err);
  }
}

export async function listPaymentHistory(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const validatedQuery = (
      req as Request & {
        validatedQuery: Parameters<typeof paymentService.listGlobalPaymentHistory>[1];
      }
    ).validatedQuery;
    const result = await paymentService.listGlobalPaymentHistory(req.user!.id, validatedQuery);
    sendSuccess(res, result, 'Payment history fetched successfully', 200);
  } catch (err) {
    next(err);
  }
}
