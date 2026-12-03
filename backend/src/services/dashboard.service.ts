import mongoose from 'mongoose';
import { NotificationDelivery } from '../models/NotificationDelivery.js';
import { PaymentOccurrence } from '../models/PaymentOccurrence.js';
import { Reminder } from '../models/Reminder.js';
import { getOccurrenceKey } from '../utils/dateCalc.js';
import {
  computeCurrentMonthStatus,
  getCurrentOccurrenceMapForReminders,
} from './payment.service.js';

export async function getDashboardSummary(userId: string, userTimezone: string) {
  const userObjId = new mongoose.Types.ObjectId(userId);
  const now = new Date();
  const currentMonthKey = getOccurrenceKey(now, userTimezone);

  const [reminders, recentOccurrences, recentDeliveries] = await Promise.all([
    Reminder.find({ userId: userObjId, deletedAt: null }).sort({ nextRunAt: 1 }).lean(),
    PaymentOccurrence.find({ userId: userObjId })
      .sort({ updatedAt: -1 })
      .limit(8)
      .populate('reminderId', 'title category personName currency')
      .lean(),
    NotificationDelivery.find({ userId: userObjId })
      .sort({ createdAt: -1 })
      .limit(8)
      .populate('reminderId', 'title category personName')
      .lean(),
  ]);

  const occMap = await getCurrentOccurrenceMapForReminders(reminders, now);

  let activeReminders = 0;
  let pausedReminders = 0;
  let upcomingPayments = 0;
  let paidThisMonth = 0;
  let pendingPayments = 0;
  let overduePayments = 0;
  let totalMonthlyKnownAmount = 0;
  let knownAmountCount = 0;
  let variableAmountCount = 0;
  const currencyMap = new Map<string, { total: number; count: number }>();

  const enrichedReminders = reminders.map((rem) => {
    const remMonthKey = getOccurrenceKey(now, rem.timezone);
    const occ = occMap.get(`${rem._id.toString()}:${remMonthKey}`) ?? null;
    const currentOccurrence = computeCurrentMonthStatus(rem, occ, now);

    if (rem.status === 'ACTIVE') {
      activeReminders += 1;
      if (typeof rem.amount === 'number' && rem.amount > 0) {
        totalMonthlyKnownAmount += rem.amount;
        knownAmountCount += 1;
        const currCode = rem.currency || 'INR';
        const existingBucket = currencyMap.get(currCode) ?? { total: 0, count: 0 };
        currencyMap.set(currCode, {
          total: existingBucket.total + rem.amount,
          count: existingBucket.count + 1,
        });
      } else {
        variableAmountCount += 1;
      }

      if (currentOccurrence.status === 'PENDING') {
        upcomingPayments += 1;
      }
    } else {
      pausedReminders += 1;
    }

    if (currentOccurrence.status === 'PAID') {
      paidThisMonth += 1;
    } else if (currentOccurrence.status === 'OVERDUE') {
      overduePayments += 1;
    } else if (rem.status === 'ACTIVE') {
      pendingPayments += 1;
    }

    return {
      ...rem,
      currentOccurrence,
    };
  });

  const upcomingReminders = enrichedReminders
    .filter((r) => r.status === 'ACTIVE')
    .slice(0, 10);

  const recentActivity = recentOccurrences.map((occ) => {
    const rem = occ.reminderId as unknown as {
      _id?: mongoose.Types.ObjectId;
      title?: string;
      category?: string;
      personName?: string | null;
      currency?: string;
    } | null;

    const effectiveStatus =
      occ.status === 'PENDING' && now.getTime() > new Date(occ.dueDate).getTime()
        ? 'OVERDUE'
        : occ.status;

    return {
      _id: occ._id,
      reminderId: rem?._id?.toString() ?? occ.reminderId?.toString(),
      reminderTitle: rem?.title ?? 'Deleted Reminder',
      category: rem?.category ?? 'OTHER',
      personName: rem?.personName ?? null,
      occurrenceKey: occ.occurrenceKey,
      dueDate: occ.dueDate,
      amountDue: occ.amountDue,
      amountPaid: occ.amountPaid,
      currency: occ.currency || rem?.currency || 'INR',
      status: effectiveStatus,
      paidAt: occ.paidAt,
      updatedAt: occ.updatedAt,
    };
  });

  const formattedDeliveries = recentDeliveries.map((d) => {
    const rem = d.reminderId as unknown as {
      _id?: mongoose.Types.ObjectId;
      title?: string;
      category?: string;
      personName?: string | null;
    } | null;

    return {
      _id: d._id,
      reminderId: rem?._id?.toString() ?? d.reminderId?.toString(),
      reminderTitle: rem?.title ?? 'Deleted Reminder',
      occurrenceKey: d.occurrenceKey,
      channel: d.channel,
      status: d.status,
      providerName: d.providerName,
      providerMessageId: d.providerMessageId,
      errorMessage: d.errorMessage,
      sentAt: d.sentAt,
      attempts: d.attempts,
      createdAt: d.createdAt,
    };
  });

  const currencyTotals = Array.from(currencyMap.entries()).map(([currency, bucket]) => ({
    currency,
    total: Number(bucket.total.toFixed(2)),
    count: bucket.count,
  }));

  return {
    currentMonthKey,
    counts: {
      totalReminders: reminders.length,
      activeReminders,
      pausedReminders,
      upcomingPayments,
      paidThisMonth,
      pendingPayments,
      overduePayments,
    },
    totals: {
      totalMonthlyKnownAmount: Number(totalMonthlyKnownAmount.toFixed(2)),
      knownAmountCount,
      variableAmountCount,
      currencyTotals,
    },
    upcomingReminders,
    recentActivity,
    recentDeliveries: formattedDeliveries,
  };
}
