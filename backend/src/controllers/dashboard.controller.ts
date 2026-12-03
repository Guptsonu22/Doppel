import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { getDashboardSummary } from '../services/dashboard.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

export async function dashboardSummary(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const summary = await getDashboardSummary(req.user!.id, req.user!.timezone);
    sendSuccess(res, summary, 'Dashboard summary fetched successfully', 200);
  } catch (err) {
    next(err);
  }
}
