export type ReminderCategory = 'STAFF_SALARY' | 'RENT' | 'ELECTRICITY' | 'UTILITY' | 'OTHER';
export type ReminderFrequency = 'MONTHLY';
export type ReminderStatus = 'ACTIVE' | 'PAUSED';
export type NotificationChannel = 'IN_APP' | 'EMAIL' | 'PUSH';
export type PaymentStatus = 'PENDING' | 'PAID' | 'OVERDUE' | 'SKIPPED';

export interface User {
  id: string;
  name: string;
  email: string;
  timezone: string;
  createdAt: string;
  updatedAt: string;
}

export interface CurrentOccurrence {
  occurrenceKey: string;
  status: 'PAID' | 'PENDING' | 'OVERDUE';
  dueDate: string;
  amountDue: number | null;
  amountPaid: number | null;
  paidAt: string | null;
}

export interface Reminder {
  _id: string;
  userId: string;
  title: string;
  category: ReminderCategory;
  personName: string | null;
  description: string | null;
  amount: number | null;
  currency: string;
  dueDay: number;
  reminderTime: string;
  timezone: string;
  frequency: ReminderFrequency;
  notificationChannel: NotificationChannel;
  status: ReminderStatus;
  nextRunAt: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  currentOccurrence: CurrentOccurrence;
}

export interface ReminderFormValues {
  title: string;
  category: ReminderCategory;
  personName: string | null;
  description: string | null;
  amount: number | null;
  currency: string;
  dueDay: number;
  reminderTime: string;
  timezone: string;
  frequency: ReminderFrequency;
  notificationChannel: NotificationChannel;
  status: ReminderStatus;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaymentHistoryRecord {
  _id: string;
  reminderId: string;
  reminderTitle: string;
  category: ReminderCategory;
  personName: string | null;
  reminderDeleted: boolean;
  occurrenceKey: string;
  dueDate: string;
  amountDue: number | null;
  amountPaid: number | null;
  currency: string;
  status: PaymentStatus;
  paidAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationDeliveryItem {
  _id: string;
  reminderId: string;
  reminderTitle: string;
  occurrenceKey: string;
  channel: NotificationChannel;
  status: 'MOCK_DELIVERED' | 'SENT' | 'FAILED' | 'SKIPPED';
  providerName: string;
  providerMessageId: string | null;
  errorMessage: string | null;
  sentAt: string | null;
  attempts: number;
  createdAt: string;
}

export interface DashboardSummary {
  currentMonthKey: string;
  counts: {
    totalReminders: number;
    activeReminders: number;
    pausedReminders: number;
    upcomingPayments: number;
    paidThisMonth: number;
    pendingPayments: number;
    overduePayments: number;
  };
  totals: {
    totalMonthlyKnownAmount: number;
    knownAmountCount: number;
    variableAmountCount: number;
    currencyTotals?: Array<{ currency: string; total: number; count: number }>;
  };
  upcomingReminders: Reminder[];
  recentActivity: PaymentHistoryRecord[];
  recentDeliveries: NotificationDeliveryItem[];
}

export interface ApiSuccessResponse<T> {
  success: true;
  message: string;
  data: T;
}

export interface ApiErrorResponse {
  success: false;
  message: string;
  code: string;
  details?: Record<string, string[]>;
}
