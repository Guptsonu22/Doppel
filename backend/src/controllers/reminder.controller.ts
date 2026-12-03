import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import * as reminderService from '../services/reminder.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

export async function createReminder(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const reminder = await reminderService.createReminder(req.user!.id, req.body);
    sendSuccess(res, { reminder }, 'Reminder created successfully', 201);
  } catch (err) {
    next(err);
  }
}

export async function listReminders(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const validatedQuery = (
      req as Request & { validatedQuery: Parameters<typeof reminderService.listReminders>[1] }
    ).validatedQuery;
    const result = await reminderService.listReminders(req.user!.id, validatedQuery);
    sendSuccess(res, result, 'Reminders fetched successfully', 200);
  } catch (err) {
    next(err);
  }
}

export async function getReminder(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const reminder = await reminderService.getReminderById(req.user!.id, id);
    sendSuccess(res, { reminder }, 'Reminder fetched successfully', 200);
  } catch (err) {
    next(err);
  }
}

export async function updateReminder(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const reminder = await reminderService.updateReminder(req.user!.id, id, req.body);
    sendSuccess(res, { reminder }, 'Reminder updated successfully', 200);
  } catch (err) {
    next(err);
  }
}

export async function updateReminderStatus(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const reminder = await reminderService.updateReminderStatus(
      req.user!.id,
      id,
      req.body.status
    );
    sendSuccess(res, { reminder }, 'Reminder status updated successfully', 200);
  } catch (err) {
    next(err);
  }
}

export async function deleteReminder(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const result = await reminderService.softDeleteReminder(req.user!.id, id);
    sendSuccess(res, result, 'Reminder deleted successfully', 200);
  } catch (err) {
    next(err);
  }
}
