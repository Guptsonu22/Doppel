import mongoose from 'mongoose';
import { AppError } from './AppError.js';

const OBJECT_ID_HEX_REGEX = /^[a-fA-F0-9]{24}$/;

/**
 * Strictly checks for a 24-character hex MongoDB ObjectId string.
 * Prevents Mongoose's 12-character ASCII string quirk where non-hex strings
 * like "abcdefghijkl" pass `ObjectId.isValid`.
 */
export function isValidObjectIdString(id: unknown): id is string {
  return typeof id === 'string' && OBJECT_ID_HEX_REGEX.test(id) && mongoose.Types.ObjectId.isValid(id);
}

export function assertValidObjectId(id: unknown, fieldName = 'reminder ID'): mongoose.Types.ObjectId {
  if (!isValidObjectIdString(id)) {
    throw new AppError(`Invalid ${fieldName}`, 400, 'INVALID_OBJECT_ID');
  }
  return new mongoose.Types.ObjectId(id);
}
