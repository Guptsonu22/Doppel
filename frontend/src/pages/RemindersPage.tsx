import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  Edit3,
  History,
  Pause,
  Play,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { MarkPaidModal } from '../components/MarkPaidModal';
import { Pagination } from '../components/Pagination';
import {
  CategoryBadge,
  PaymentStatusBadge,
  ReminderStatusBadge,
} from '../components/StatusBadge';
import { useToast } from '../hooks/useToast';
import { getApiErrorMessage } from '../services/api';
import {
  deleteReminder,
  listReminders,
  updateReminderStatus,
} from '../services/reminder.service';
import type { PaginationMeta, Reminder, ReminderCategory, ReminderStatus } from '../types';
import { formatMoney, formatOrdinalDay, formatZonedDateTime } from '../utils/format';

export function RemindersPage() {
  const { showToast } = useToast();

  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'ALL' | ReminderCategory>('ALL');
  const [status, setStatus] = useState<'ALL' | ReminderStatus>('ALL');
  const [paymentStatus, setPaymentStatus] = useState<'ALL' | 'PAID' | 'PENDING' | 'OVERDUE'>('ALL');
  const [sortBy, setSortBy] = useState<'nextRunAt' | 'amount' | 'title' | 'createdAt'>('nextRunAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payingReminder, setPayingReminder] = useState<Reminder | null>(null);
  const [deletingReminder, setDeletingReminder] = useState<Reminder | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchReminders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listReminders({
        search: search.trim() || undefined,
        category,
        status,
        paymentStatus,
        sortBy,
        sortOrder,
        page,
        limit: 10,
      });
      setReminders(data.reminders);
      setPagination(data.pagination);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to fetch reminders'));
    } finally {
      setLoading(false);
    }
  }, [search, category, status, paymentStatus, sortBy, sortOrder, page]);

  useEffect(() => {
    void fetchReminders();
  }, [fetchReminders]);

  const handleToggleStatus = async (rem: Reminder) => {
    const nextStatus = rem.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    try {
      await updateReminderStatus(rem._id, nextStatus);
      showToast(`Reminder ${nextStatus === 'ACTIVE' ? 'resumed' : 'paused'}`);
      await fetchReminders();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to update status'), 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingReminder) return;
    setDeleting(true);
    try {
      await deleteReminder(deletingReminder._id);
      showToast('Reminder deleted');
      setDeletingReminder(null);
      await fetchReminders();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to delete reminder'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">All Reminders</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Search, filter, sort, and manage recurring monthly obligations
          </p>
        </div>
        <Link
          to="/reminders/new"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
        >
          <Plus className="w-4 h-4" />
          Create Reminder
        </Link>
      </div>

      {/* Filters Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search title or payee..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value as 'ALL' | ReminderCategory);
            setPage(1);
          }}
          aria-label="Filter by category"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="ALL">All Categories</option>
          <option value="STAFF_SALARY">Staff Salaries</option>
          <option value="RENT">Rent</option>
          <option value="ELECTRICITY">Electricity</option>
          <option value="UTILITY">Utility</option>
          <option value="OTHER">Other</option>
        </select>

        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as 'ALL' | ReminderStatus);
            setPage(1);
          }}
          aria-label="Filter by schedule status"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="ALL">All Schedule Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="PAUSED">Paused</option>
        </select>

        <select
          value={paymentStatus}
          onChange={(e) => {
            setPaymentStatus(e.target.value as 'ALL' | 'PAID' | 'PENDING' | 'OVERDUE');
            setPage(1);
          }}
          aria-label="Filter by current month payment status"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="ALL">All Payment Statuses</option>
          <option value="PAID">Paid This Month</option>
          <option value="PENDING">Pending</option>
          <option value="OVERDUE">Overdue</option>
        </select>

        <select
          value={`${sortBy}:${sortOrder}`}
          onChange={(e) => {
            const [by, order] = e.target.value.split(':') as [
              'nextRunAt' | 'amount' | 'title' | 'createdAt',
              'asc' | 'desc',
            ];
            setSortBy(by);
            setSortOrder(order);
            setPage(1);
          }}
          aria-label="Sort reminders"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="nextRunAt:asc">Upcoming Due Date (Soonest)</option>
          <option value="nextRunAt:desc">Upcoming Due Date (Latest)</option>
          <option value="amount:desc">Amount (High to Low)</option>
          <option value="amount:asc">Amount (Low to High)</option>
          <option value="title:asc">Title (A–Z)</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        {error ? (
          <div className="p-6 text-sm text-rose-700 bg-rose-50">{error}</div>
        ) : loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading reminders...</div>
        ) : reminders.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-slate-900">No reminders found</p>
            <p className="text-xs text-slate-500 mt-1">
              Try adjusting your search or create a new monthly reminder.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Reminder</th>
                    <th className="py-3 px-4">Amount</th>
                    <th className="py-3 px-4">Monthly Due</th>
                    <th className="py-3 px-4">Next Run</th>
                    <th className="py-3 px-4">Channel</th>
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
                          {formatOrdinalDay(rem.dueDay)} · {rem.reminderTime}
                          <span className="block text-slate-400">{rem.timezone}</span>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                          {formatZonedDateTime(rem.nextRunAt, rem.timezone)}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                          {rem.notificationChannel}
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
                              title={rem.status === 'ACTIVE' ? 'Pause' : 'Resume'}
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
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                            >
                              <History className="w-3.5 h-3.5" />
                            </Link>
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
            <Pagination pagination={pagination} onPageChange={(next) => setPage(next)} />
          </>
        )}
      </div>

      {payingReminder && (
        <MarkPaidModal
          reminder={payingReminder}
          onClose={() => setPayingReminder(null)}
          onPaid={() => {
            setPayingReminder(null);
            showToast('Payment recorded');
            void fetchReminders();
          }}
        />
      )}

      {deletingReminder && (
        <ConfirmDialog
          title="Delete Reminder"
          description={`Delete "${deletingReminder.title}"? Future reminders will stop while historical payments remain available.`}
          loading={deleting}
          onCancel={() => setDeletingReminder(null)}
          onConfirm={() => void handleConfirmDelete()}
        />
      )}
    </div>
  );
}
