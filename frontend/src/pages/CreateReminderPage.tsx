import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ReminderForm } from '../components/ReminderForm';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { getApiErrorMessage } from '../services/api';
import { createReminder } from '../services/reminder.service';
import type { ReminderFormValues } from '../types';

export function CreateReminderPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initialValues: ReminderFormValues = {
    title: '',
    category: 'STAFF_SALARY',
    personName: '',
    description: '',
    amount: 4000,
    currency: 'INR',
    dueDay: 5,
    reminderTime: '09:00',
    timezone: user?.timezone || 'Asia/Kolkata',
    frequency: 'MONTHLY',
    notificationChannel: 'IN_APP',
    status: 'ACTIVE',
  };

  const handleSubmit = async (values: ReminderFormValues) => {
    setError(null);
    setSubmitting(true);
    try {
      await createReminder(values);
      showToast('Monthly reminder created');
      navigate('/reminders');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to create reminder'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Create Reminder</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Schedule a recurring monthly salary or utility payment reminder.
        </p>
      </div>

      <ReminderForm
        initialValues={initialValues}
        submitLabel="Create Reminder"
        submitting={submitting}
        error={error}
        onSubmit={handleSubmit}
        onCancel={() => navigate(-1)}
      />
    </div>
  );
}
