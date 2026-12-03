import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Plus, RefreshCw } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { MarkPaidModal } from '../components/MarkPaidModal';
import { ReminderTable } from '../components/ReminderTable';
import { PaymentStatusBadge } from '../components/StatusBadge';
import { SummaryCards } from '../components/SummaryCards';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { getApiErrorMessage } from '../services/api';
import { fetchDashboardSummary } from '../services/payment.service';
import {
  deleteReminder,
  listReminders,
  updateReminderStatus,
} from '../services/reminder.service';
import type { DashboardSummary, Reminder } from '../types';
import { formatMoney, formatZonedDateTime } from '../utils/format';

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
  const { user } = useAuth();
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

  const filterReqSeqRef = useRef(0);

  const loadFilteredReminders = useCallback(
    async (filter: DashboardFilterKey) => {
      const seq = ++filterReqSeqRef.current;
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
        if (seq === filterReqSeqRef.current) {
          setFilteredReminders(res.reminders);
        }
      } catch (err) {
        if (seq === filterReqSeqRef.current) {
          showToast(getApiErrorMessage(err, 'Failed to filter reminders'), 'error');
        }
      } finally {
        if (seq === filterReqSeqRef.current) {
          setListLoading(false);
        }
      }
    },
    [showToast]
  );

  const loadSummaryOnly = useCallback(async () => {
    setError(null);
    try {
      const data = await fetchDashboardSummary();
      setSummary(data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load dashboard'));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadSummaryOnly(), loadFilteredReminders(activeFilter)]);
  }, [activeFilter, loadFilteredReminders, loadSummaryOnly]);

  // Fetch summary on initial mount only; filter changes only reload the reminder list
  useEffect(() => {
    void loadSummaryOnly();
  }, [loadSummaryOnly]);

  useEffect(() => {
    void loadFilteredReminders(activeFilter);
  }, [activeFilter, loadFilteredReminders]);

  const handleToggleStatus = async (rem: Reminder) => {
    const nextStatus = rem.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    try {
      await updateReminderStatus(rem._id, nextStatus);
      showToast(`Reminder ${nextStatus === 'ACTIVE' ? 'resumed' : 'paused'}`);
      await refreshAll();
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
      await refreshAll();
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
          onClick={() => void refreshAll()}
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
            onClick={() => void refreshAll()}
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
                onClick={() => setActiveFilter(opt.key)}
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
          <ReminderTable
            reminders={filteredReminders}
            onMarkPaid={setPayingReminder}
            onToggleStatus={(rem) => void handleToggleStatus(rem)}
            onDelete={setDeletingReminder}
          />
        )}
      </section>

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
                      Month: {act.occurrenceKey} · Due {formatZonedDateTime(act.dueDate, user?.timezone)}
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
                      {formatZonedDateTime(del.sentAt || del.createdAt, user?.timezone)}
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
            void refreshAll();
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
