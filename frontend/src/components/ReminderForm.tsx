import React, { useState } from 'react';
import type {
  NotificationChannel,
  ReminderCategory,
  ReminderFormValues,
  ReminderStatus,
} from '../types';
import { getAvailableTimezones } from '../utils/format';

interface ReminderFormProps {
  initialValues: ReminderFormValues;
  submitLabel: string;
  submitting: boolean;
  error: string | null;
  onSubmit: (values: ReminderFormValues) => Promise<void>;
  onCancel: () => void;
}

export function ReminderForm({
  initialValues,
  submitLabel,
  submitting,
  error,
  onSubmit,
  onCancel,
}: ReminderFormProps) {
  const [title, setTitle] = useState(initialValues.title);
  const [category, setCategory] = useState<ReminderCategory>(initialValues.category);
  const [personName, setPersonName] = useState(initialValues.personName ?? '');
  const [description, setDescription] = useState(initialValues.description ?? '');
  const [isVariableAmount, setIsVariableAmount] = useState(initialValues.amount === null);
  const [amount, setAmount] = useState(
    initialValues.amount !== null ? String(initialValues.amount) : ''
  );
  const [currency, setCurrency] = useState(initialValues.currency);
  const [dueDay, setDueDay] = useState(String(initialValues.dueDay));
  const [reminderTime, setReminderTime] = useState(initialValues.reminderTime);
  const [timezone, setTimezone] = useState(initialValues.timezone);
  const [notificationChannel, setNotificationChannel] = useState<NotificationChannel>(
    initialValues.notificationChannel
  );
  const [status, setStatus] = useState<ReminderStatus>(initialValues.status);
  const [localError, setLocalError] = useState<string | null>(null);

  const availableTimezones = getAvailableTimezones();
  const timezoneOptions = availableTimezones.includes(timezone)
    ? availableTimezones
    : [timezone, ...availableTimezones];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (!title.trim()) {
      setLocalError('Title is required.');
      return;
    }

    const parsedDueDay = Number(dueDay);
    if (!Number.isInteger(parsedDueDay) || parsedDueDay < 1 || parsedDueDay > 31) {
      setLocalError('Due day must be an integer between 1 and 31.');
      return;
    }

    let parsedAmount: number | null = null;
    if (!isVariableAmount) {
      parsedAmount = Number(amount);
      if (!amount.trim() || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
        setLocalError('Enter a positive amount or mark this reminder as variable amount.');
        return;
      }
    }

    await onSubmit({
      title: title.trim(),
      category,
      personName: personName.trim() || null,
      description: description.trim() || null,
      amount: parsedAmount,
      currency: currency.trim().toUpperCase(),
      dueDay: parsedDueDay,
      reminderTime,
      timezone: timezone.trim(),
      frequency: 'MONTHLY',
      notificationChannel,
      status,
    });
  };

  const displayedError = localError || error;

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-6">
      {displayedError && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-800">
          {displayedError}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div className="sm:col-span-2">
          <label htmlFor="rem-title" className="block text-sm font-medium text-slate-700 mb-1">
            Title <span className="text-rose-600">*</span>
          </label>
          <input
            id="rem-title"
            type="text"
            required
            maxLength={150}
            placeholder="e.g. Cook Salary, House Rent, Electricity Bill"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div>
          <label htmlFor="rem-category" className="block text-sm font-medium text-slate-700 mb-1">
            Category <span className="text-rose-600">*</span>
          </label>
          <select
            id="rem-category"
            value={category}
            onChange={(e) => setCategory(e.target.value as ReminderCategory)}
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="STAFF_SALARY">Staff Salary</option>
            <option value="RENT">Rent</option>
            <option value="ELECTRICITY">Electricity</option>
            <option value="UTILITY">Utility</option>
            <option value="OTHER">Other</option>
          </select>
        </div>

        <div>
          <label htmlFor="rem-payee" className="block text-sm font-medium text-slate-700 mb-1">
            Person or Payee Name (optional)
          </label>
          <input
            id="rem-payee"
            type="text"
            maxLength={100}
            placeholder="e.g. Ramesh, BESCOM, Landlord"
            value={personName}
            onChange={(e) => setPersonName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="rem-desc" className="block text-sm font-medium text-slate-700 mb-1">
            Description (optional)
          </label>
          <textarea
            id="rem-desc"
            rows={2}
            maxLength={500}
            placeholder="Optional payment instructions or reference details"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="rem-amount" className="block text-sm font-medium text-slate-700">
              Amount
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={isVariableAmount}
                onChange={(e) => {
                  setIsVariableAmount(e.target.checked);
                  if (e.target.checked) setAmount('');
                }}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Variable / unknown bill
            </label>
          </div>
          <input
            id="rem-amount"
            type="number"
            step="0.01"
            min="0.01"
            disabled={isVariableAmount}
            placeholder={isVariableAmount ? 'Variable monthly bill' : 'e.g. 4000'}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div>
          <label htmlFor="rem-currency" className="block text-sm font-medium text-slate-700 mb-1">
            Currency
          </label>
          <select
            id="rem-currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="INR">INR (Indian Rupee)</option>
            <option value="USD">USD (US Dollar)</option>
            <option value="EUR">EUR (Euro)</option>
            <option value="GBP">GBP (British Pound)</option>
            <option value="SGD">SGD (Singapore Dollar)</option>
            <option value="AED">AED (UAE Dirham)</option>
          </select>
        </div>

        <div>
          <label htmlFor="rem-dueday" className="block text-sm font-medium text-slate-700 mb-1">
            Due Day of Month (1–31) <span className="text-rose-600">*</span>
          </label>
          <input
            id="rem-dueday"
            type="number"
            min={1}
            max={31}
            required
            value={dueDay}
            onChange={(e) => setDueDay(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
          <p className="mt-1 text-xs text-slate-500">
            Shorter months automatically use the final calendar day (e.g. Feb 28/29).
          </p>
        </div>

        <div>
          <label htmlFor="rem-time" className="block text-sm font-medium text-slate-700 mb-1">
            Reminder Time <span className="text-rose-600">*</span>
          </label>
          <input
            id="rem-time"
            type="time"
            required
            value={reminderTime}
            onChange={(e) => setReminderTime(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div>
          <label htmlFor="rem-tz" className="block text-sm font-medium text-slate-700 mb-1">
            Timezone (IANA) <span className="text-rose-600">*</span>
          </label>
          <select
            id="rem-tz"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            {timezoneOptions.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="rem-channel" className="block text-sm font-medium text-slate-700 mb-1">
            Notification Channel
          </label>
          <select
            id="rem-channel"
            value={notificationChannel}
            onChange={(e) => setNotificationChannel(e.target.value as NotificationChannel)}
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="IN_APP">In-App</option>
            <option value="EMAIL">Email (Mock Adapter in Dev)</option>
            <option value="PUSH">Push (Mock Adapter in Dev)</option>
          </select>
        </div>

        <div>
          <label htmlFor="rem-freq" className="block text-sm font-medium text-slate-700 mb-1">
            Frequency
          </label>
          <input
            id="rem-freq"
            type="text"
            value="MONTHLY"
            disabled
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-600"
          />
        </div>

        <div>
          <label htmlFor="rem-status" className="block text-sm font-medium text-slate-700 mb-1">
            Status
          </label>
          <select
            id="rem-status"
            value={status}
            onChange={(e) => setStatus(e.target.value as ReminderStatus)}
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="ACTIVE">Active</option>
            <option value="PAUSED">Paused</option>
          </select>
        </div>
      </div>

      <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="px-5 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50"
        >
          {submitting ? 'Saving...' : submitLabel}
        </button>
      </div>
    </form>
  );
}
