import type { PaymentStatus, ReminderCategory, ReminderStatus } from '../types';
import { CATEGORY_LABELS } from '../utils/format';

export function PaymentStatusBadge({ status }: { status: PaymentStatus | 'PAID' | 'PENDING' | 'OVERDUE' }) {
  const styles: Record<string, string> = {
    PAID: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
    OVERDUE: 'bg-rose-50 text-rose-700 border-rose-200',
    SKIPPED: 'bg-slate-100 text-slate-600 border-slate-200',
  };

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
        styles[status] || styles.PENDING
      }`}
    >
      {status}
    </span>
  );
}

export function ReminderStatusBadge({ status }: { status: ReminderStatus }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border ${
        status === 'ACTIVE'
          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
          : 'bg-slate-100 text-slate-600 border-slate-200'
      }`}
    >
      {status === 'ACTIVE' ? 'Active' : 'Paused'}
    </span>
  );
}

export function CategoryBadge({ category }: { category: ReminderCategory }) {
  const styles: Record<ReminderCategory, string> = {
    STAFF_SALARY: 'bg-sky-50 text-sky-700 border-sky-200',
    RENT: 'bg-violet-50 text-violet-700 border-violet-200',
    ELECTRICITY: 'bg-yellow-50 text-yellow-800 border-yellow-200',
    UTILITY: 'bg-teal-50 text-teal-700 border-teal-200',
    OTHER: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border ${styles[category]}`}
    >
      {CATEGORY_LABELS[category]}
    </span>
  );
}
