import { api } from './api';
import type { ApiSuccessResponse, User } from '../types';

export interface AuthResult {
  user: User;
  token: string;
}

export async function register(payload: {
  name: string;
  email: string;
  password: string;
  timezone: string;
}): Promise<AuthResult> {
  const res = await api.post<ApiSuccessResponse<AuthResult>>('/auth/register', payload);
  return res.data.data;
}

export async function login(payload: {
  email: string;
  password: string;
}): Promise<AuthResult> {
  const res = await api.post<ApiSuccessResponse<AuthResult>>('/auth/login', payload);
  return res.data.data;
}

export async function fetchMe(): Promise<User> {
  const res = await api.get<ApiSuccessResponse<{ user: User }>>('/auth/me');
  return res.data.data.user;
}

export async function updateMe(payload: {
  name?: string;
  timezone?: string;
}): Promise<User> {
  const res = await api.patch<ApiSuccessResponse<{ user: User }>>('/auth/me', payload);
  return res.data.data.user;
}
