import React, { useEffect, useState } from 'react';
import { Globe2 } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { getApiErrorMessage } from '../services/api';
import { updateMe } from '../services/auth.service';
import { getAvailableTimezones } from '../utils/format';

export function SettingsPage() {
  const { user, setUser } = useAuth();
  const { showToast } = useToast();

  const [name, setName] = useState(user?.name ?? '');
  const [timezone, setTimezone] = useState(user?.timezone ?? 'Asia/Kolkata');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setName(user.name);
      setTimezone(user.timezone);
    }
  }, [user]);

  const availableTimezones = getAvailableTimezones();
  const timezoneOptions = availableTimezones.includes(timezone)
    ? availableTimezones
    : [timezone, ...availableTimezones];

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }

    setSaving(true);
    try {
      const updated = await updateMe({ name: trimmedName, timezone });
      setUser(updated);
      showToast('Profile and timezone preferences saved');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to save settings'));
    } finally {
      setSaving(false);
    }
  };

  let previewLocalTime = '—';
  try {
    previewLocalTime = new Intl.DateTimeFormat('en-IN', {
      timeZone: timezone,
      dateStyle: 'full',
      timeStyle: 'medium',
    }).format(new Date());
  } catch {
    previewLocalTime = 'Invalid timezone';
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Settings &amp; Timezone</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Manage your profile and default IANA timezone for new reminders and dashboard cycles.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-5"
      >
        {error && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-800">
            {error}
          </div>
        )}

        <div>
          <label htmlFor="set-email" className="block text-sm font-medium text-slate-700 mb-1">
            Email
          </label>
          <input
            id="set-email"
            type="email"
            value={user?.email ?? ''}
            disabled
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-500"
          />
        </div>

        <div>
          <label htmlFor="set-name" className="block text-sm font-medium text-slate-700 mb-1">
            Full Name
          </label>
          <input
            id="set-name"
            type="text"
            required
            minLength={2}
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div>
          <label htmlFor="set-tz" className="block text-sm font-medium text-slate-700 mb-1">
            Default IANA Timezone
          </label>
          <select
            id="set-tz"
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

        <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 flex items-start gap-3">
          <Globe2 className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
          <div className="text-xs text-slate-600 space-y-1">
            <p className="font-medium text-slate-800">Current time in {timezone}:</p>
            <p>{previewLocalTime}</p>
            <p className="text-slate-500 pt-1">
              All scheduled timestamps are converted from your selected IANA timezone and stored
              in UTC in MongoDB so the background scheduler evaluates due jobs consistently.
            </p>
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </form>
    </div>
  );
}
