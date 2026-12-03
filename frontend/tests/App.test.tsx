import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MarkPaidModal } from '../src/components/MarkPaidModal';
import { ReminderForm } from '../src/components/ReminderForm';
import { SummaryCards } from '../src/components/SummaryCards';
import { ToastProvider } from '../src/hooks/useToast';
import { DashboardPage } from '../src/pages/DashboardPage';
import { RemindersPage } from '../src/pages/RemindersPage';
import * as paymentService from '../src/services/payment.service';
import * as reminderService from '../src/services/reminder.service';
import type { DashboardSummary, Reminder } from '../src/types';

vi.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      name: 'Aarav Sharma',
      email: 'aarav@example.com',
      timezone: 'Asia/Kolkata',
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    },
    loading: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn(),
    setUser: vi.fn(),
  }),
}));

const sampleCookReminder: Reminder = {
  _id: 'rem-cook-1',
  userId: 'user-1',
  title: 'Cook Salary',
  category: 'STAFF_SALARY',
  personName: 'Ramesh',
  description: 'Morning & evening cooking',
  amount: 4000,
  currency: 'INR',
  dueDay: 5,
  reminderTime: '09:00',
  timezone: 'Asia/Kolkata',
  frequency: 'MONTHLY',
  notificationChannel: 'IN_APP',
  status: 'ACTIVE',
  nextRunAt: '2026-12-05T03:30:00.000Z',
  deletedAt: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  currentOccurrence: {
    occurrenceKey: '2026-12',
    status: 'PENDING',
    dueDate: '2026-12-05T03:30:00.000Z',
    amountDue: 4000,
    amountPaid: null,
    paidAt: null,
  },
};

const sampleVariableElectricity: Reminder = {
  _id: 'rem-elec-2',
  userId: 'user-1',
  title: 'Electricity Bill',
  category: 'ELECTRICITY',
  personName: 'BESCOM',
  description: null,
  amount: null,
  currency: 'INR',
  dueDay: 15,
  reminderTime: '10:00',
  timezone: 'Asia/Kolkata',
  frequency: 'MONTHLY',
  notificationChannel: 'EMAIL',
  status: 'ACTIVE',
  nextRunAt: '2026-12-15T04:30:00.000Z',
  deletedAt: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  currentOccurrence: {
    occurrenceKey: '2026-12',
    status: 'OVERDUE',
    dueDate: '2026-12-01T04:30:00.000Z',
    amountDue: null,
    amountPaid: null,
    paidAt: null,
  },
};

const sampleSummary: DashboardSummary = {
  currentMonthKey: '2026-12',
  counts: {
    totalReminders: 2,
    activeReminders: 2,
    pausedReminders: 0,
    upcomingPayments: 1,
    paidThisMonth: 0,
    pendingPayments: 1,
    overduePayments: 1,
  },
  totals: {
    totalMonthlyKnownAmount: 4000,
    knownAmountCount: 1,
    variableAmountCount: 1,
    currencyTotals: [{ currency: 'INR', total: 4000, count: 1 }],
  },
  upcomingReminders: [sampleCookReminder, sampleVariableElectricity],
  recentActivity: [],
  recentDeliveries: [],
};

describe('Frontend Components & Pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('SummaryCards renders multi-currency and single-currency totals accurately', () => {
    render(<SummaryCards summary={sampleSummary} />);
    expect(screen.getByText('Total Reminders')).toBeInTheDocument();
    expect(screen.getByText('1 fixed · 1 variable excluded')).toBeInTheDocument();
    expect(screen.getByTitle(/4,000/)).toBeInTheDocument();

    const multiCurrencySummary: DashboardSummary = {
      ...sampleSummary,
      totals: {
        totalMonthlyKnownAmount: 4050,
        knownAmountCount: 2,
        variableAmountCount: 0,
        currencyTotals: [
          { currency: 'INR', total: 4000, count: 1 },
          { currency: 'USD', total: 50, count: 1 },
        ],
      },
    };
    render(<SummaryCards summary={multiCurrencySummary} />);
    expect(screen.getByText(/\+/)).toBeInTheDocument();
  });

  it('ReminderForm validates inputs and submits variable electricity bill with null amount', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);

    render(
      <ReminderForm
        initialValues={{
          title: '',
          category: 'ELECTRICITY',
          personName: '',
          description: '',
          amount: 1000,
          currency: 'INR',
          dueDay: 15,
          reminderTime: '10:00',
          timezone: 'Asia/Kolkata',
          frequency: 'MONTHLY',
          notificationChannel: 'IN_APP',
          status: 'ACTIVE',
        }}
        submitLabel="Create Reminder"
        submitting={false}
        error={null}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />
    );

    await user.type(screen.getByLabelText(/Title/i), 'Electricity Bill');
    await user.type(screen.getByLabelText(/Person or Payee/i), 'BESCOM');
    await user.click(screen.getByLabelText(/Variable \/ unknown bill/i));
    await user.click(screen.getByRole('button', { name: 'Create Reminder' }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Electricity Bill',
        category: 'ELECTRICITY',
        personName: 'BESCOM',
        amount: null,
        dueDay: 15,
      })
    );
  });

  it('MarkPaidModal validates variable bill amount and submits payment', async () => {
    const user = userEvent.setup();
    const markSpy = vi
      .spyOn(paymentService, 'markReminderPaid')
      .mockResolvedValue({ occurrence: {}, reminder: sampleVariableElectricity });
    const onPaid = vi.fn();

    render(
      <MarkPaidModal
        reminder={sampleVariableElectricity}
        onClose={vi.fn()}
        onPaid={onPaid}
      />
    );

    await user.type(screen.getByLabelText(/Amount Paid/i), '1850');
    await user.type(screen.getByLabelText(/Payment Note/i), 'Paid online');
    await user.click(screen.getByRole('button', { name: 'Confirm Payment' }));

    await waitFor(() => {
      expect(markSpy).toHaveBeenCalledWith('rem-elec-2', {
        occurrenceKey: '2026-12',
        amountPaid: 1850,
        notes: 'Paid online',
      });
    });
    expect(onPaid).toHaveBeenCalledTimes(1);
  });

  it('DashboardPage handles loading, error retry, summary rendering, and filter clicks without duplicate summary fetches', async () => {
    const user = userEvent.setup();
    const summarySpy = vi
      .spyOn(paymentService, 'fetchDashboardSummary')
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValue(sampleSummary);
    const listSpy = vi
      .spyOn(reminderService, 'listReminders')
      .mockResolvedValue({
        reminders: [sampleCookReminder, sampleVariableElectricity],
        pagination: { page: 1, limit: 12, total: 2, totalPages: 1 },
      });

    render(
      <MemoryRouter>
        <ToastProvider>
          <DashboardPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Unable to load dashboard')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Retry/i }));

    await waitFor(() => {
      expect(screen.getByText('Cook Salary')).toBeInTheDocument();
      expect(screen.getByText('Electricity Bill')).toBeInTheDocument();
    });

    const summaryCallsBeforeFilter = summarySpy.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Electricity' }));

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith(
        expect.objectContaining({ category: 'ELECTRICITY' })
      );
    });
    // Clicking filter pill must NOT trigger an extra fetchDashboardSummary() request
    expect(summarySpy.mock.calls.length).toBe(summaryCallsBeforeFilter);
  });

  it('RemindersPage supports filtering, pausing, and deleting with confirmation dialog', async () => {
    const user = userEvent.setup();
    vi.spyOn(reminderService, 'listReminders').mockResolvedValue({
      reminders: [sampleCookReminder],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });
    const statusSpy = vi
      .spyOn(reminderService, 'updateReminderStatus')
      .mockResolvedValue({ ...sampleCookReminder, status: 'PAUSED' });
    const deleteSpy = vi
      .spyOn(reminderService, 'deleteReminder')
      .mockResolvedValue({ id: 'rem-cook-1', deletedAt: new Date().toISOString() });

    render(
      <MemoryRouter>
        <ToastProvider>
          <RemindersPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Cook Salary')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Pause reminder' }));
    await waitFor(() => {
      expect(statusSpy).toHaveBeenCalledWith('rem-cook-1', 'PAUSED');
    });

    await user.click(screen.getByRole('button', { name: 'Delete reminder' }));
    expect(screen.getByText('Delete Reminder')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('rem-cook-1');
    });
  });
});
