import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ReminderForm } from '../components/ReminderForm';
import { useToast } from '../hooks/useToast';
import { getApiErrorMessage } from '../services/api';
import { getReminder, updateReminder } from '../services/reminder.service';
import type { Reminder, ReminderFormValues } from '../types';

export function EditReminderPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [reminder, setReminder] = useState<Reminder | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    getReminder(id)
      .then((data) => {
        if (active) setReminder(data);
      })
      .catch((err) => {
        if (active) setLoadError(getApiErrorMessage(err, 'Failed to load reminder'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  const handleSubmit = async (values: ReminderFormValues) => {
    if (!id) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      await updateReminder(id, values);
      showToast('Reminder updated & next schedule recalculated');
      navigate('/reminders');
    } catch (err) {
      setSubmitError(getApiErrorMessage(err, 'Failed to update reminder'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto p-6 bg-white border border-slate-200 rounded-xl animate-pulse h-80" />
    );
  }

  if (loadError || !reminder) {
    return (
      <div className="max-w-3xl mx-auto rounded-xl bg-rose-50 border border-rose-200 p-6 text-rose-800">
        {loadError ?? 'Reminder not found'}
      </div>
    );
  }

  const initialValues: ReminderFormValues = {
    title: reminder.title,
    category: reminder.category,
    personName: reminder.personName,
    description: reminder.description,
    amount: reminder.amount,
    currency: reminder.currency,
    dueDay: reminder.dueDay,
    reminderTime: reminder.reminderTime,
    timezone: reminder.timezone,
    frequency: reminder.frequency,
    notificationChannel: reminder.notificationChannel,
    status: reminder.status,
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Edit Reminder</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Updating due day, time, or timezone automatically recalculates the next UTC run time.
        </p>
      </div>

      <ReminderForm
        initialValues={initialValues}
        submitLabel="Save Changes"
        submitting={submitting}
        error={submitError}
        onSubmit={handleSubmit}
        onCancel={() => navigate(-1)}
      />
    </div>
  );
}
