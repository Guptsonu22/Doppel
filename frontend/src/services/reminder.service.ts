import { api } from './api';
import type {
  ApiSuccessResponse,
  PaginationMeta,
  Reminder,
  ReminderCategory,
  ReminderFormValues,
  ReminderStatus,
} from '../types';

export interface ListRemindersParams {
  search?: string;
  category?: 'ALL' | ReminderCategory;
  status?: 'ALL' | ReminderStatus;
  paymentStatus?: 'ALL' | 'PAID' | 'PENDING' | 'OVERDUE';
  page?: number;
  limit?: number;
  sortBy?: 'nextRunAt' | 'createdAt' | 'amount' | 'title';
  sortOrder?: 'asc' | 'desc';
}

export async function listReminders(params: ListRemindersParams = {}): Promise<{
  reminders: Reminder[];
  pagination: PaginationMeta;
}> {
  const res = await api.get<
    ApiSuccessResponse<{ reminders: Reminder[]; pagination: PaginationMeta }>
  >('/reminders', { params });
  return res.data.data;
}

export async function getReminder(id: string): Promise<Reminder> {
  const res = await api.get<ApiSuccessResponse<{ reminder: Reminder }>>(`/reminders/${id}`);
  return res.data.data.reminder;
}

export async function createReminder(payload: ReminderFormValues): Promise<Reminder> {
  const res = await api.post<ApiSuccessResponse<{ reminder: Reminder }>>('/reminders', payload);
  return res.data.data.reminder;
}

export async function updateReminder(
  id: string,
  payload: Partial<ReminderFormValues>
): Promise<Reminder> {
  const res = await api.put<ApiSuccessResponse<{ reminder: Reminder }>>(
    `/reminders/${id}`,
    payload
  );
  return res.data.data.reminder;
}

export async function updateReminderStatus(
  id: string,
  status: ReminderStatus
): Promise<Reminder> {
  const res = await api.patch<ApiSuccessResponse<{ reminder: Reminder }>>(
    `/reminders/${id}/status`,
    { status }
  );
  return res.data.data.reminder;
}

export async function deleteReminder(id: string): Promise<{ id: string; deletedAt: string }> {
  const res = await api.delete<ApiSuccessResponse<{ id: string; deletedAt: string }>>(
    `/reminders/${id}`
  );
  return res.data.data;
}
