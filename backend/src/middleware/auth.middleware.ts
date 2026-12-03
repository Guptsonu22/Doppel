import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { isValidObjectIdString } from '../utils/objectId.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  timezone: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

interface JwtPayload {
  sub?: unknown;
  email?: unknown;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new AppError('Authentication token is required', 401, 'UNAUTHORIZED');
    }

    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      throw new AppError('Authentication token is required', 401, 'UNAUTHORIZED');
    }

    let decoded: JwtPayload;
    try {
      const verified = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
      if (!verified || typeof verified !== 'object') {
        throw new Error('Malformed token payload');
      }
      decoded = verified as JwtPayload;
    } catch {
      throw new AppError('Invalid or expired authentication token', 401, 'INVALID_TOKEN');
    }

    if (!isValidObjectIdString(decoded.sub)) {
      throw new AppError('Invalid authentication token subject', 401, 'INVALID_TOKEN');
    }

    const user = await User.findById(decoded.sub).select('name email timezone').lean();
    if (!user) {
      throw new AppError('Authenticated user no longer exists', 401, 'UNAUTHORIZED');
    }

    req.user = {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      timezone: user.timezone,
    };

    next();
  } catch (err) {
    next(err);
  }
}
