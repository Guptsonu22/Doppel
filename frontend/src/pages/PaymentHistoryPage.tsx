import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Pagination } from '../components/Pagination';
import { PaymentStatusBadge } from '../components/StatusBadge';
import { useAuth } from '../hooks/useAuth';
import { getApiErrorMessage } from '../services/api';
import { fetchPaymentHistory, fetchReminderHistory } from '../services/payment.service';
import type { PaginationMeta, PaymentHistoryRecord, PaymentStatus } from '../types';
import { formatMoney, formatZonedDateTime } from '../utils/format';

export function PaymentHistoryPage() {
  const { user } = useAuth();
  const { id: reminderId } = useParams<{ id: string }>();

  const [reminderTitle, setReminderTitle] = useState<string | null>(null);
  const [records, setRecords] = useState<PaymentHistoryRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });

  const [monthFilter, setMonthFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PaymentStatus>('ALL');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (reminderId) {
        const res = await fetchReminderHistory(reminderId);
        setReminderTitle(res.reminder.title);
        setRecords(
          res.history.map((h) => ({
            _id: h._id,
            reminderId: res.reminder._id,
            reminderTitle: res.reminder.title,
            category: res.reminder.category,
            personName: res.reminder.personName,
            reminderDeleted: Boolean(res.reminder.deletedAt),
            occurrenceKey: h.occurrenceKey,
            dueDate: h.dueDate,
            amountDue: h.amountDue,
            amountPaid: h.amountPaid,
            currency: h.currency,
            status: h.effectiveStatus,
            paidAt: h.paidAt,
            notes: h.notes,
            createdAt: h.dueDate,
            updatedAt: h.paidAt ?? h.dueDate,
          }))
        );
        setPagination({
          page: 1,
          limit: res.history.length || 15,
          total: res.history.length,
          totalPages: 1,
        });
      } else {
        setReminderTitle(null);
        const res = await fetchPaymentHistory({
          occurrenceKey: monthFilter || undefined,
          status: statusFilter,
          page,
          limit: 15,
        });
        setRecords(res.records);
        setPagination(res.pagination);
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to fetch payment history'));
    } finally {
      setLoading(false);
    }
  }, [reminderId, monthFilter, statusFilter, page]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          {reminderId && (
            <Link
              to="/history"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-500 mb-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              All Payment History
            </Link>
          )}
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            {reminderTitle ? `Payment History: ${reminderTitle}` : 'Payment History'}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Monthly payment occurrences, billed amounts, and settlement timestamps
          </p>
        </div>
      </div>

      {!reminderId && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center gap-4">
          <div>
            <label htmlFor="hist-month" className="block text-xs font-medium text-slate-500 mb-1">
              Billing Month
            </label>
            <input
              id="hist-month"
              type="month"
              value={monthFilter}
              onChange={(e) => {
                setMonthFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="hist-status" className="block text-xs font-medium text-slate-500 mb-1">
              Payment Status
            </label>
            <select
              id="hist-status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'ALL' | PaymentStatus);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="PAID">Paid</option>
              <option value="PENDING">Pending</option>
              <option value="OVERDUE">Overdue</option>
            </select>
          </div>

          {(monthFilter || statusFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setMonthFilter('');
                setStatusFilter('ALL');
                setPage(1);
              }}
              className="mt-5 text-xs font-medium text-indigo-600 hover:text-indigo-500"
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        {error ? (
          <div className="p-6 text-sm text-rose-700 bg-rose-50">{error}</div>
        ) : loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading payment history...</div>
        ) : records.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-slate-900">No payment records found</p>
            <p className="text-xs text-slate-500 mt-1">
              Mark a reminder as paid to record your first monthly settlement.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Reminder Title</th>
                    <th className="py-3 px-4">Billing Month</th>
                    <th className="py-3 px-4">Due Date</th>
                    <th className="py-3 px-4">Amount Due</th>
                    <th className="py-3 px-4">Amount Paid</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Paid Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {records.map((rec) => (
                    <tr key={rec._id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4">
                        <span className="font-medium text-slate-900">{rec.reminderTitle}</span>
                        {rec.reminderDeleted && (
                          <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                            Archived
                          </span>
                        )}
                        {rec.notes && (
                          <p className="text-xs text-slate-500 mt-0.5">{rec.notes}</p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-700">
                        {rec.occurrenceKey}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {formatZonedDateTime(rec.dueDate, user?.timezone)}
                      </td>
                      <td className="py-3.5 px-4 text-slate-700 whitespace-nowrap">
                        {formatMoney(rec.amountDue, rec.currency)}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {rec.amountPaid !== null
                          ? formatMoney(rec.amountPaid, rec.currency)
                          : '—'}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <PaymentStatusBadge status={rec.status} />
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {formatZonedDateTime(rec.paidAt, user?.timezone)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination pagination={pagination} onPageChange={(next) => setPage(next)} />
          </>
        )}
      </div>
    </div>
  );
}
