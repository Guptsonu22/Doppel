import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/AppError.js';
import { sendError } from '../utils/apiResponse.js';

export function notFoundHandler(_req: Request, res: Response): Response {
  return sendError(res, 'Route not found', 'NOT_FOUND', 404);
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): Response {
  if (err instanceof AppError) {
    return sendError(res, err.message, err.code, err.statusCode, err.details);
  }

  // Handle malformed JSON bodies cleanly
  if (err instanceof SyntaxError && 'body' in err) {
    return sendError(res, 'Malformed JSON request payload', 'INVALID_JSON', 400);
  }

  // Handle oversized request payload from body-parser / express.json
  if (
    typeof err === 'object' &&
    err !== null &&
    (('type' in err && (err as { type?: unknown }).type === 'entity.too.large') ||
      ('status' in err && (err as { status?: unknown }).status === 413))
  ) {
    return sendError(res, 'Request payload exceeds allowed size limit', 'PAYLOAD_TOO_LARGE', 413);
  }

  // Handle Mongoose CastError (invalid ObjectId)
  if (err instanceof mongoose.Error.CastError) {
    return sendError(res, 'Invalid resource identifier', 'INVALID_OBJECT_ID', 400);
  }

  // Handle Mongoose ValidationError
  if (err instanceof mongoose.Error.ValidationError) {
    const firstMsg = Object.values(err.errors)[0]?.message ?? 'Validation error';
    return sendError(res, firstMsg, 'VALIDATION_ERROR', 400);
  }

  // Handle MongoDB duplicate key errors (E11000)
  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: unknown }).code === 11000
  ) {
    return sendError(res, 'Duplicate record violates uniqueness constraint', 'DUPLICATE_RECORD', 409);
  }

  const errorObj = err instanceof Error ? err : new Error(String(err));
  logger.error('Unhandled request error', {
    method: req.method,
    path: req.originalUrl,
    error: errorObj.message,
  });

  return sendError(res, 'An unexpected internal error occurred', 'INTERNAL_ERROR', 500);
}
