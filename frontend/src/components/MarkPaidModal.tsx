import React, { useState } from 'react';
import { X } from 'lucide-react';
import { getApiErrorMessage } from '../services/api';
import { markReminderPaid } from '../services/payment.service';
import type { Reminder } from '../types';
import { formatMoney } from '../utils/format';

interface MarkPaidModalProps {
  reminder: Reminder;
  onClose: () => void;
  onPaid: () => void;
}

export function MarkPaidModal({ reminder, onClose, onPaid }: MarkPaidModalProps) {
  const defaultOccurrence = reminder.currentOccurrence.occurrenceKey;
  const [occurrenceKey, setOccurrenceKey] = useState(defaultOccurrence);
  const [amountPaid, setAmountPaid] = useState(
    reminder.amount !== null ? String(reminder.amount) : ''
  );
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(occurrenceKey)) {
      setError('Billing month must be in YYYY-MM format.');
      return;
    }

    const parsedAmount = amountPaid.trim() === '' ? undefined : Number(amountPaid);
    if (reminder.amount === null && (parsedAmount === undefined || Number.isNaN(parsedAmount) || parsedAmount <= 0)) {
      setError('Please enter the actual positive amount paid for this variable bill.');
      return;
    }
    if (parsedAmount !== undefined && (Number.isNaN(parsedAmount) || parsedAmount <= 0)) {
      setError('Amount paid must be a positive number.');
      return;
    }

    setSubmitting(true);
    try {
      await markReminderPaid(reminder._id, {
        occurrenceKey,
        amountPaid: parsedAmount,
        notes: notes.trim() || undefined,
      });
      onPaid();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to mark payment as paid'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mark-paid-title"
        className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="mark-paid-title" className="text-base font-semibold text-slate-900">
              Mark Payment as Paid
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {reminder.title}
              {reminder.personName ? ` · ${reminder.personName}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 rounded"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-800">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="pay-month" className="block text-sm font-medium text-slate-700 mb-1">
              Billing Month
            </label>
            <input
              id="pay-month"
              type="month"
              value={occurrenceKey}
              onChange={(e) => setOccurrenceKey(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label htmlFor="pay-amount" className="block text-sm font-medium text-slate-700 mb-1">
              Amount Paid ({reminder.currency}){' '}
              {reminder.amount === null ? (
                <span className="text-rose-600">*</span>
              ) : (
                <span className="text-slate-400 font-normal">
                  (Expected: {formatMoney(reminder.amount, reminder.currency)})
                </span>
              )}
            </label>
            <input
              id="pay-amount"
              type="number"
              step="0.01"
              min="0.01"
              placeholder={reminder.amount === null ? 'Enter billed amount' : String(reminder.amount)}
              value={amountPaid}
              onChange={(e) => setAmountPaid(e.target.value)}
              required={reminder.amount === null}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label htmlFor="pay-notes" className="block text-sm font-medium text-slate-700 mb-1">
              Payment Note (optional)
            </label>
            <input
              id="pay-notes"
              type="text"
              maxLength={300}
              placeholder="e.g. Paid via UPI / Cash"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
            Recording this payment settles billing month <strong>{occurrenceKey}</strong> without
            disabling next month&apos;s recurring schedule.
          </p>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Confirm Payment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
