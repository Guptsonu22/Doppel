import { api } from './api';
import type {
  ApiSuccessResponse,
  DashboardSummary,
  PaginationMeta,
  PaymentHistoryRecord,
  PaymentStatus,
  Reminder,
} from '../types';

export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  const res = await api.get<ApiSuccessResponse<DashboardSummary>>('/dashboard/summary');
  return res.data.data;
}

export async function markReminderPaid(
  reminderId: string,
  payload: {
    occurrenceKey?: string;
    amountPaid?: number;
    notes?: string;
  }
): Promise<{ occurrence: unknown; reminder: Reminder }> {
  const res = await api.patch<
    ApiSuccessResponse<{ occurrence: unknown; reminder: Reminder }>
  >(`/reminders/${reminderId}/pay`, payload);
  return res.data.data;
}

export async function fetchPaymentHistory(params: {
  occurrenceKey?: string;
  status?: 'ALL' | PaymentStatus;
  page?: number;
  limit?: number;
}): Promise<{
  records: PaymentHistoryRecord[];
  pagination: PaginationMeta;
}> {
  const res = await api.get<
    ApiSuccessResponse<{ records: PaymentHistoryRecord[]; pagination: PaginationMeta }>
  >('/payments/history', { params });
  return res.data.data;
}

export async function fetchReminderHistory(reminderId: string): Promise<{
  reminder: Reminder;
  history: Array<{
    _id: string;
    occurrenceKey: string;
    dueDate: string;
    amountDue: number | null;
    amountPaid: number | null;
    currency: string;
    status: PaymentStatus;
    effectiveStatus: PaymentStatus;
    paidAt: string | null;
    notes: string | null;
  }>;
}> {
  const res = await api.get<
    ApiSuccessResponse<{
      reminder: Reminder;
      history: Array<{
        _id: string;
        occurrenceKey: string;
        dueDate: string;
        amountDue: number | null;
        amountPaid: number | null;
        currency: string;
        status: PaymentStatus;
        effectiveStatus: PaymentStatus;
        paidAt: string | null;
        notes: string | null;
      }>;
    }>
  >(`/reminders/${reminderId}/history`);
  return res.data.data;
}
