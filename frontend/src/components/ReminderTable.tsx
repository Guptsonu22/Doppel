import { Link } from 'react-router-dom';
import { Check, Edit3, History, Pause, Play, Trash2 } from 'lucide-react';
import type { Reminder } from '../types';
import { formatMoney, formatOrdinalDay, formatZonedDateTime } from '../utils/format';
import { CategoryBadge, PaymentStatusBadge, ReminderStatusBadge } from './StatusBadge';

interface ReminderTableProps {
  reminders: Reminder[];
  showChannel?: boolean;
  onMarkPaid: (reminder: Reminder) => void;
  onToggleStatus: (reminder: Reminder) => void;
  onDelete: (reminder: Reminder) => void;
}

export function ReminderTable({
  reminders,
  showChannel = false,
  onMarkPaid,
  onToggleStatus,
  onDelete,
}: ReminderTableProps) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <th className="py-3 px-4">Reminder</th>
            <th className="py-3 px-4">Amount</th>
            <th className="py-3 px-4">Monthly Due</th>
            <th className="py-3 px-4">Next Run (Local)</th>
            {showChannel && <th className="py-3 px-4">Channel</th>}
            <th className="py-3 px-4">This Month</th>
            <th className="py-3 px-4 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 text-sm">
          {reminders.map((rem) => {
            const isPaid = rem.currentOccurrence.status === 'PAID';
            return (
              <tr key={rem._id} className="hover:bg-slate-50/70">
                <td className="py-3.5 px-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-900">{rem.title}</span>
                    <CategoryBadge category={rem.category} />
                    <ReminderStatusBadge status={rem.status} />
                  </div>
                  {rem.personName && (
                    <p className="text-xs text-slate-500 mt-0.5">Payee: {rem.personName}</p>
                  )}
                </td>
                <td className="py-3.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                  {formatMoney(rem.amount, rem.currency)}
                </td>
                <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                  Every {formatOrdinalDay(rem.dueDay)} at {rem.reminderTime}
                  <span className="block text-slate-400">{rem.timezone}</span>
                </td>
                <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                  {formatZonedDateTime(rem.nextRunAt, rem.timezone)}
                </td>
                {showChannel && (
                  <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                    {rem.notificationChannel}
                  </td>
                )}
                <td className="py-3.5 px-4 whitespace-nowrap">
                  <PaymentStatusBadge status={rem.currentOccurrence.status} />
                </td>
                <td className="py-3.5 px-4 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1.5">
                    {!isPaid && (
                      <button
                        type="button"
                        onClick={() => onMarkPaid(rem)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Mark Paid
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleStatus(rem)}
                      title={rem.status === 'ACTIVE' ? 'Pause reminder' : 'Resume reminder'}
                      aria-label={rem.status === 'ACTIVE' ? 'Pause reminder' : 'Resume reminder'}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                    >
                      {rem.status === 'ACTIVE' ? (
                        <Pause className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <Link
                      to={`/reminders/${rem._id}/history`}
                      title="Payment history"
                      aria-label="Payment history"
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                    >
                      <History className="w-3.5 h-3.5" />
                    </Link>
                    <Link
                      to={`/reminders/${rem._id}/edit`}
                      title="Edit reminder"
                      aria-label="Edit reminder"
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => onDelete(rem)}
                      title="Delete reminder"
                      aria-label="Delete reminder"
                      className="p-1.5 rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
