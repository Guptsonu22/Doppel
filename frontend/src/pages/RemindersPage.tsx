import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { MarkPaidModal } from '../components/MarkPaidModal';
import { Pagination } from '../components/Pagination';
import { ReminderTable } from '../components/ReminderTable';
import { useToast } from '../hooks/useToast';
import { getApiErrorMessage } from '../services/api';
import {
  deleteReminder,
  listReminders,
  updateReminderStatus,
} from '../services/reminder.service';
import type { PaginationMeta, Reminder, ReminderCategory, ReminderStatus } from '../types';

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
  const [debouncedSearch, setDebouncedSearch] = useState('');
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

  const requestSeqRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchReminders = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await listReminders({
        search: debouncedSearch || undefined,
        category,
        status,
        paymentStatus,
        sortBy,
        sortOrder,
        page,
        limit: 10,
      });
      if (seq === requestSeqRef.current) {
        setReminders(data.reminders);
        setPagination(data.pagination);
      }
    } catch (err) {
      if (seq === requestSeqRef.current) {
        setError(getApiErrorMessage(err, 'Failed to fetch reminders'));
      }
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [debouncedSearch, category, status, paymentStatus, sortBy, sortOrder, page]);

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
            <ReminderTable
              reminders={reminders}
              showChannel
              onMarkPaid={setPayingReminder}
              onToggleStatus={(rem) => void handleToggleStatus(rem)}
              onDelete={setDeletingReminder}
            />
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
