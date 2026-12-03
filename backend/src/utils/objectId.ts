import mongoose from 'mongoose';
import { AppError } from './AppError.js';

export function assertValidObjectId(id: string, fieldName = 'reminder ID'): mongoose.Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(`Invalid ${fieldName}`, 400, 'INVALID_OBJECT_ID');
  }
  return new mongoose.Types.ObjectId(id);
}
