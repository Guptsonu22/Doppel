import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Check,
  Edit3,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { MarkPaidModal } from '../components/MarkPaidModal';
import {
  CategoryBadge,
  PaymentStatusBadge,
  ReminderStatusBadge,
} from '../components/StatusBadge';
import { SummaryCards } from '../components/SummaryCards';
import { useToast } from '../hooks/useToast';
import { getApiErrorMessage } from '../services/api';
import { fetchDashboardSummary } from '../services/payment.service';
import {
  deleteReminder,
  listReminders,
  updateReminderStatus,
} from '../services/reminder.service';
import type { DashboardSummary, Reminder } from '../types';
import { formatMoney, formatOrdinalDay, formatZonedDateTime } from '../utils/format';

type DashboardFilterKey =
  | 'ALL'
  | 'STAFF_SALARY'
  | 'RENT'
  | 'ELECTRICITY'
  | 'PAID'
  | 'PENDING'
  | 'OVERDUE';

const FILTER_OPTIONS: Array<{ key: DashboardFilterKey; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'STAFF_SALARY', label: 'Staff salaries' },
  { key: 'RENT', label: 'Rent' },
  { key: 'ELECTRICITY', label: 'Electricity' },
  { key: 'PAID', label: 'Paid' },
  { key: 'PENDING', label: 'Pending' },
  { key: 'OVERDUE', label: 'Overdue' },
];

export function DashboardPage() {
  const { showToast } = useToast();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [filteredReminders, setFilteredReminders] = useState<Reminder[]>([]);
  const [activeFilter, setActiveFilter] = useState<DashboardFilterKey>('ALL');
  const [loading, setLoading] = useState(true);
  const [listLoading, setListLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [payingReminder, setPayingReminder] = useState<Reminder | null>(null);
  const [deletingReminder, setDeletingReminder] = useState<Reminder | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadFilteredReminders = useCallback(async (filter: DashboardFilterKey) => {
    setListLoading(true);
    try {
      const params: Parameters<typeof listReminders>[0] = {
        page: 1,
        limit: 12,
        sortBy: 'nextRunAt',
        sortOrder: 'asc',
      };
      if (filter === 'STAFF_SALARY' || filter === 'RENT' || filter === 'ELECTRICITY') {
        params.category = filter;
      } else if (filter === 'PAID' || filter === 'PENDING' || filter === 'OVERDUE') {
        params.paymentStatus = filter;
      }
      const res = await listReminders(params);
      setFilteredReminders(res.reminders);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to filter reminders'), 'error');
    } finally {
      setListLoading(false);
    }
  }, [showToast]);

  const loadDashboard = useCallback(async () => {
    setError(null);
    try {
      const data = await fetchDashboardSummary();
      setSummary(data);
      await loadFilteredReminders(activeFilter);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load dashboard'));
    } finally {
      setLoading(false);
    }
  }, [activeFilter, loadFilteredReminders]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleFilterClick = (filter: DashboardFilterKey) => {
    setActiveFilter(filter);
  };

  const handleToggleStatus = async (rem: Reminder) => {
    const nextStatus = rem.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    try {
      await updateReminderStatus(rem._id, nextStatus);
      showToast(`Reminder ${nextStatus === 'ACTIVE' ? 'resumed' : 'paused'}`);
      await loadDashboard();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to update status'), 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingReminder) return;
    setDeleting(true);
    try {
      await deleteReminder(deletingReminder._id);
      showToast('Reminder deleted (history preserved)');
      setDeletingReminder(null);
      await loadDashboard();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to delete reminder'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-56 bg-slate-200 rounded" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
        <div className="h-64 bg-white border border-slate-200 rounded-xl" />
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div className="rounded-xl bg-rose-50 border border-rose-200 p-6 text-rose-900">
        <p className="font-semibold">Unable to load dashboard</p>
        <p className="text-sm mt-1">{error ?? 'Unknown error'}</p>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-600 text-white text-sm font-medium hover:bg-rose-700"
        >
          <RefreshCw className="w-4 h-4" />
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Dashboard</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Monthly overview for <span className="font-medium">{summary.currentMonthKey}</span>
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
          <Link
            to="/reminders/new"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            New Reminder
          </Link>
        </div>
      </div>

      <SummaryCards summary={summary} />

      {/* Reminders Section with Quick Filters */}
      <section className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Upcoming &amp; Monthly Reminders
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Filter by category or current month payment status
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => handleFilterClick(opt.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                  activeFilter === opt.key
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {listLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading reminders...</div>
        ) : filteredReminders.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-800">No reminders match this filter</p>
            <p className="text-xs text-slate-500 mt-1">
              Create a new reminder or clear your active filter.
            </p>
            <Link
              to="/reminders/new"
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Reminder
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Reminder</th>
                  <th className="py-3 px-4">Amount</th>
                  <th className="py-3 px-4">Schedule</th>
                  <th className="py-3 px-4">Next Run (Local)</th>
                  <th className="py-3 px-4">This Month</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredReminders.map((rem) => {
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
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <PaymentStatusBadge status={rem.currentOccurrence.status} />
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {!isPaid && (
                            <button
                              type="button"
                              onClick={() => setPayingReminder(rem)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Mark Paid
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleToggleStatus(rem)}
                            title={rem.status === 'ACTIVE' ? 'Pause reminder' : 'Resume reminder'}
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                          >
                            {rem.status === 'ACTIVE' ? (
                              <Pause className="w-3.5 h-3.5" />
                            ) : (
                              <Play className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <Link
                            to={`/reminders/${rem._id}/edit`}
                            title="Edit reminder"
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => setDeletingReminder(rem)}
                            title="Delete reminder"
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
        )}
      </section>

      {/* Bottom Grid: Recent Payment Activity + Recent Worker Notification Deliveries */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Recent Payment Activity</h2>
            <Link to="/history" className="text-xs font-medium text-indigo-600 hover:text-indigo-500">
              View all
            </Link>
          </div>
          {summary.recentActivity.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No payment activity recorded yet.</p>
          ) : (
            <ul className="divide-y divide-slate-200">
              {summary.recentActivity.map((act) => (
                <li key={act._id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {act.reminderTitle}
                    </p>
                    <p className="text-xs text-slate-500">
                      Month: {act.occurrenceKey} · Due {formatZonedDateTime(act.dueDate)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold text-slate-900">
                      {act.amountPaid !== null
                        ? formatMoney(act.amountPaid, act.currency)
                        : formatMoney(act.amountDue, act.currency)}
                    </p>
                    <div className="mt-1">
                      <PaymentStatusBadge status={act.status} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-indigo-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Recent Worker Deliveries
              </h2>
            </div>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600">
              Mock Provider
            </span>
          </div>
          {summary.recentDeliveries.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">
              No background notification deliveries logged yet.
            </p>
          ) : (
            <ul className="divide-y divide-slate-200">
              {summary.recentDeliveries.map((del) => (
                <li key={del._id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {del.reminderTitle} ({del.occurrenceKey})
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      Channel: {del.channel} · Provider: {del.providerName}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                        del.status === 'FAILED'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-sky-50 text-sky-700 border-sky-200'
                      }`}
                    >
                      {del.status}
                    </span>
                    <p className="text-[11px] text-slate-400 mt-1">
                      {formatZonedDateTime(del.sentAt || del.createdAt)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {payingReminder && (
        <MarkPaidModal
          reminder={payingReminder}
          onClose={() => setPayingReminder(null)}
          onPaid={() => {
            setPayingReminder(null);
            showToast('Payment marked as paid');
            void loadDashboard();
          }}
        />
      )}

      {deletingReminder && (
        <ConfirmDialog
          title="Delete Reminder"
          description={`Are you sure you want to delete "${deletingReminder.title}"? Future scheduled notifications will stop immediately, while existing payment history remains preserved.`}
          loading={deleting}
          onCancel={() => setDeletingReminder(null)}
          onConfirm={() => void handleConfirmDelete()}
        />
      )}
    </div>
  );
}
