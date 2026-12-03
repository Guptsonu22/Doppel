import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { IUser, User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';

export interface PublicUserDto {
  id: string;
  name: string;
  email: string;
  timezone: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthResponseDto {
  user: PublicUserDto;
  token: string;
}

function toPublicUser(user: IUser): PublicUserDto {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    timezone: user.timezone,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function signToken(user: IUser): string {
  return jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
    },
    env.JWT_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    }
  );
}

export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
  timezone: string;
}): Promise<AuthResponseDto> {
  const existing = await User.findOne({ email: input.email }).select('_id').lean();
  if (existing) {
    throw new AppError('An account with this email already exists', 409, 'EMAIL_ALREADY_EXISTS');
  }

  const passwordHash = await bcrypt.hash(input.password, 12);
  const user = await User.create({
    name: input.name,
    email: input.email,
    passwordHash,
    timezone: input.timezone,
  });

  return {
    user: toPublicUser(user),
    token: signToken(user),
  };
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<AuthResponseDto> {
  const user = await User.findOne({ email: input.email }).select('+passwordHash');
  if (!user) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  return {
    user: toPublicUser(user),
    token: signToken(user),
  };
}

export async function getUserProfile(userId: string): Promise<PublicUserDto> {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }
  return toPublicUser(user);
}

export async function updateUserProfile(
  userId: string,
  updates: { name?: string; timezone?: string }
): Promise<PublicUserDto> {
  const user = await User.findByIdAndUpdate(
    userId,
    { $set: updates },
    { new: true, runValidators: true }
  );
  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }
  return toPublicUser(user);
}
