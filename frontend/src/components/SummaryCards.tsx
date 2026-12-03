import {
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  IndianRupee,
  Layers,
} from 'lucide-react';
import type { DashboardSummary } from '../types';
import { formatMoney } from '../utils/format';

export function SummaryCards({ summary }: { summary: DashboardSummary }) {
  const { counts, totals } = summary;
  const currencyTotals = totals.currencyTotals ?? [];

  let totalAmountDisplay = formatMoney(totals.totalMonthlyKnownAmount, 'INR');
  if (currencyTotals.length === 1) {
    totalAmountDisplay = formatMoney(currencyTotals[0].total, currencyTotals[0].currency);
  } else if (currencyTotals.length > 1) {
    totalAmountDisplay = currencyTotals
      .map((entry) => formatMoney(entry.total, entry.currency))
      .join(' + ');
  }

  const cards = [
    {
      label: 'Total Reminders',
      value: String(counts.totalReminders),
      sub: `${counts.activeReminders} active · ${counts.pausedReminders} paused`,
      icon: Layers,
      accent: 'text-slate-700 bg-slate-100',
    },
    {
      label: 'Upcoming Payments',
      value: String(counts.upcomingPayments),
      sub: `For ${summary.currentMonthKey}`,
      icon: CalendarCheck2,
      accent: 'text-indigo-700 bg-indigo-50',
    },
    {
      label: 'Paid This Month',
      value: String(counts.paidThisMonth),
      sub: 'Settled occurrences',
      icon: CheckCircle2,
      accent: 'text-emerald-700 bg-emerald-50',
    },
    {
      label: 'Pending Payments',
      value: String(counts.pendingPayments),
      sub: 'Awaiting due date',
      icon: Clock,
      accent: 'text-amber-700 bg-amber-50',
    },
    {
      label: 'Overdue Payments',
      value: String(counts.overduePayments),
      sub: 'Past due timestamp',
      icon: AlertTriangle,
      accent: 'text-rose-700 bg-rose-50',
    },
    {
      label: 'Monthly Fixed Total',
      value: totalAmountDisplay,
      sub:
        totals.variableAmountCount > 0
          ? `${totals.knownAmountCount} fixed · ${totals.variableAmountCount} variable excluded`
          : `Across ${totals.knownAmountCount} active reminder(s)`,
      icon: IndianRupee,
      accent: 'text-sky-700 bg-sky-50',
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
      {cards.map((card) => (
        <div
          key={card.label}
          className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex items-start justify-between gap-4"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
              {card.label}
            </p>
            <p className="mt-1.5 text-2xl font-semibold text-slate-900 truncate" title={card.value}>
              {card.value}
            </p>
            <p className="mt-1 text-xs text-slate-500">{card.sub}</p>
          </div>
          <div className={`p-2.5 rounded-lg shrink-0 ${card.accent}`}>
            <card.icon className="w-5 h-5" />
          </div>
        </div>
      ))}
    </div>
  );
}
