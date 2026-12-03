import mongoose from 'mongoose';
import {
  IPaymentOccurrence,
  PaymentOccurrence,
  PaymentStatus,
} from '../models/PaymentOccurrence.js';
import { IReminder, Reminder } from '../models/Reminder.js';
import { AppError } from '../utils/AppError.js';
import { getDueDateForOccurrence, getOccurrenceKey } from '../utils/dateCalc.js';
import { assertValidObjectId } from '../utils/objectId.js';

export interface CurrentMonthStatusInfo {
  occurrenceKey: string;
  status: 'PAID' | 'PENDING' | 'OVERDUE';
  dueDate: Date;
  amountDue: number | null;
  amountPaid: number | null;
  paidAt: Date | null;
}

export function computeCurrentMonthStatus(
  reminder: Pick<IReminder, '_id' | 'dueDay' | 'reminderTime' | 'timezone' | 'status' | 'amount' | 'createdAt'>,
  occurrence: Pick<IPaymentOccurrence, 'status' | 'dueDate' | 'amountDue' | 'amountPaid' | 'paidAt'> | null,
  now: Date = new Date()
): CurrentMonthStatusInfo {
  const occurrenceKey = getOccurrenceKey(now, reminder.timezone);
  const dueDateThisMonth = getDueDateForOccurrence(reminder, occurrenceKey);

  if (occurrence && occurrence.status === 'PAID') {
    return {
      occurrenceKey,
      status: 'PAID',
      dueDate: occurrence.dueDate,
      amountDue: occurrence.amountDue,
      amountPaid: occurrence.amountPaid,
      paidAt: occurrence.paidAt,
    };
  }

  if (occurrence) {
    const isOverdue =
      occurrence.status === 'OVERDUE' || now.getTime() > occurrence.dueDate.getTime();
    return {
      occurrenceKey,
      status: isOverdue ? 'OVERDUE' : 'PENDING',
      dueDate: occurrence.dueDate,
      amountDue: occurrence.amountDue,
      amountPaid: occurrence.amountPaid,
      paidAt: null,
    };
  }

  const isOverdue =
    reminder.status === 'ACTIVE' &&
    now.getTime() > dueDateThisMonth.getTime() &&
    reminder.createdAt.getTime() <= dueDateThisMonth.getTime();

  return {
    occurrenceKey,
    status: isOverdue ? 'OVERDUE' : 'PENDING',
    dueDate: dueDateThisMonth,
    amountDue: reminder.amount,
    amountPaid: null,
    paidAt: null,
  };
}

export async function getCurrentOccurrenceMapForReminders(
  reminders: Array<Pick<IReminder, '_id' | 'timezone'>>,
  now: Date = new Date()
): Promise<Map<string, IPaymentOccurrence>> {
  if (reminders.length === 0) {
    return new Map();
  }

  const reminderIds = reminders.map((r) => r._id);
  const monthKeys = Array.from(new Set(reminders.map((r) => getOccurrenceKey(now, r.timezone))));

  const occurrences = await PaymentOccurrence.find({
    reminderId: { $in: reminderIds },
    occurrenceKey: { $in: monthKeys },
  }).lean();

  const map = new Map<string, IPaymentOccurrence>();
  for (const occ of occurrences) {
    map.set(`${occ.reminderId.toString()}:${occ.occurrenceKey}`, occ as unknown as IPaymentOccurrence);
  }
  return map;
}

export async function markReminderAsPaid(
  userId: string,
  reminderIdRaw: string,
  input: {
    occurrenceKey?: string;
    amountPaid?: number;
    notes?: string;
  },
  now: Date = new Date()
) {
  const reminderId = assertValidObjectId(reminderIdRaw, 'reminder ID');
  const reminder = await Reminder.findById(reminderId);

  if (!reminder || reminder.deletedAt !== null) {
    throw new AppError('Reminder not found', 404, 'REMINDER_NOT_FOUND');
  }
  if (reminder.userId.toString() !== userId) {
    throw new AppError('You do not have permission to modify this reminder', 403, 'FORBIDDEN');
  }

  const occurrenceKey = input.occurrenceKey ?? getOccurrenceKey(now, reminder.timezone);
  const existing = await PaymentOccurrence.findOne({
    reminderId: reminder._id,
    occurrenceKey,
  });

  if (existing && existing.status === 'PAID') {
    throw new AppError(
      `Payment for billing month ${occurrenceKey} has already been recorded`,
      409,
      'ALREADY_PAID'
    );
  }

  const resolvedAmountPaid =
    input.amountPaid !== undefined ? input.amountPaid : reminder.amount;

  if (resolvedAmountPaid === null || resolvedAmountPaid === undefined) {
    throw new AppError(
      'Amount paid is required for variable-amount bills',
      400,
      'AMOUNT_REQUIRED'
    );
  }
  if (!Number.isFinite(resolvedAmountPaid) || resolvedAmountPaid <= 0) {
    throw new AppError(
      'Amount paid must be a positive finite number',
      400,
      'INVALID_AMOUNT'
    );
  }

  const dueDate = existing?.dueDate ?? getDueDateForOccurrence(reminder, occurrenceKey);

  let occurrence: IPaymentOccurrence;

  if (existing) {
    const updated = await PaymentOccurrence.findOneAndUpdate(
      { _id: existing._id, status: { $ne: 'PAID' } },
      {
        $set: {
          status: 'PAID',
          amountPaid: resolvedAmountPaid,
          paidAt: now,
          notes: input.notes ?? existing.notes ?? null,
        },
      },
      { new: true }
    );
    if (!updated) {
      throw new AppError(
        `Payment for billing month ${occurrenceKey} has already been recorded`,
        409,
        'ALREADY_PAID'
      );
    }
    occurrence = updated;
  } else {
    try {
      occurrence = await PaymentOccurrence.create({
        userId: new mongoose.Types.ObjectId(userId),
        reminderId: reminder._id,
        occurrenceKey,
        dueDate,
        amountDue: reminder.amount,
        amountPaid: resolvedAmountPaid,
        currency: reminder.currency,
        status: 'PAID',
        paidAt: now,
        notes: input.notes ?? null,
      });
    } catch (err: unknown) {
      if (
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code: unknown }).code === 11000
      ) {
        throw new AppError(
          `Payment for billing month ${occurrenceKey} has already been recorded`,
          409,
          'ALREADY_PAID'
        );
      }
      throw err;
    }
  }

  return {
    occurrence,
    reminder,
  };
}

export async function getReminderHistory(userId: string, reminderIdRaw: string) {
  const reminderId = assertValidObjectId(reminderIdRaw, 'reminder ID');
  const reminder = await Reminder.findById(reminderId).lean();

  if (!reminder) {
    throw new AppError('Reminder not found', 404, 'REMINDER_NOT_FOUND');
  }
  if (reminder.userId.toString() !== userId) {
    throw new AppError('You do not have permission to access this reminder', 403, 'FORBIDDEN');
  }

  const occurrences = await PaymentOccurrence.find({
    reminderId: reminder._id,
    userId: new mongoose.Types.ObjectId(userId),
  })
    .sort({ occurrenceKey: -1, dueDate: -1 })
    .lean();

  const now = new Date();
  const formatted = occurrences.map((occ) => ({
    ...occ,
    effectiveStatus:
      occ.status === 'PENDING' && now.getTime() > new Date(occ.dueDate).getTime()
        ? ('OVERDUE' as PaymentStatus)
        : occ.status,
  }));

  return {
    reminder,
    history: formatted,
  };
}

export async function listGlobalPaymentHistory(
  userId: string,
  query: {
    occurrenceKey?: string;
    status: 'ALL' | PaymentStatus;
    page: number;
    limit: number;
  }
) {
  const userObjId = new mongoose.Types.ObjectId(userId);
  const filter: Record<string, unknown> = { userId: userObjId };

  if (query.occurrenceKey) {
    filter.occurrenceKey = query.occurrenceKey;
  }

  const now = new Date();
  if (query.status !== 'ALL') {
    if (query.status === 'OVERDUE') {
      filter.$or = [
        { status: 'OVERDUE' },
        { status: 'PENDING', dueDate: { $lt: now } },
      ];
    } else if (query.status === 'PENDING') {
      filter.status = 'PENDING';
      filter.dueDate = { $gte: now };
    } else {
      filter.status = query.status;
    }
  }

  const skip = (query.page - 1) * query.limit;

  const [items, total] = await Promise.all([
    PaymentOccurrence.find(filter)
      .sort({ dueDate: -1, updatedAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .populate('reminderId', 'title category personName currency deletedAt')
      .lean(),
    PaymentOccurrence.countDocuments(filter),
  ]);

  const records = items.map((item) => {
    const rem = item.reminderId as unknown as {
      _id?: mongoose.Types.ObjectId;
      title?: string;
      category?: string;
      personName?: string | null;
      currency?: string;
      deletedAt?: Date | null;
    } | null;

    const effectiveStatus =
      item.status === 'PENDING' && now.getTime() > new Date(item.dueDate).getTime()
        ? 'OVERDUE'
        : item.status;

    return {
      _id: item._id,
      reminderId: rem?._id?.toString() ?? item.reminderId?.toString(),
      reminderTitle: rem?.title ?? 'Deleted Reminder',
      category: rem?.category ?? 'OTHER',
      personName: rem?.personName ?? null,
      reminderDeleted: Boolean(rem?.deletedAt),
      occurrenceKey: item.occurrenceKey,
      dueDate: item.dueDate,
      amountDue: item.amountDue,
      amountPaid: item.amountPaid,
      currency: item.currency || rem?.currency || 'INR',
      status: effectiveStatus,
      paidAt: item.paidAt,
      notes: item.notes,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    };
  });

  return {
    records,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}
