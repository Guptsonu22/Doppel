import mongoose from 'mongoose';
import {
  IReminder,
  NotificationChannel,
  Reminder,
  ReminderCategory,
  ReminderFrequency,
  ReminderStatus,
} from '../models/Reminder.js';
import { AppError } from '../utils/AppError.js';
import { calculateNextRunDate, getOccurrenceKey } from '../utils/dateCalc.js';
import { assertValidObjectId } from '../utils/objectId.js';
import {
  computeCurrentMonthStatus,
  getCurrentOccurrenceMapForReminders,
} from './payment.service.js';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildScheduleVersionFilter(version: number | undefined) {
  if (typeof version === 'number') {
    return version === 1
      ? { $or: [{ scheduleVersion: 1 }, { scheduleVersion: { $exists: false } }] }
      : { scheduleVersion: version };
  }
  return { scheduleVersion: { $exists: false } };
}

export interface CreateReminderInput {
  title: string;
  category: ReminderCategory;
  personName: string | null;
  description: string | null;
  amount: number | null;
  currency: string;
  dueDay: number;
  reminderTime: string;
  timezone: string;
  frequency: ReminderFrequency;
  notificationChannel: NotificationChannel;
  status: ReminderStatus;
}

export type UpdateReminderInput = Partial<CreateReminderInput>;

export async function createReminder(userId: string, input: CreateReminderInput) {
  const now = new Date();
  const nextRunAt = calculateNextRunDate(
    {
      dueDay: input.dueDay,
      reminderTime: input.reminderTime,
      timezone: input.timezone,
      frequency: input.frequency,
    },
    now
  );

  const reminder = await Reminder.create({
    userId: new mongoose.Types.ObjectId(userId),
    ...input,
    nextRunAt,
    lockedUntil: null,
    lockToken: null,
    scheduleVersion: 1,
    deletedAt: null,
  });

  const currentOccurrence = computeCurrentMonthStatus(reminder, null, now);
  return {
    ...reminder.toJSON(),
    currentOccurrence,
  };
}

export async function listReminders(
  userId: string,
  query: {
    search?: string;
    category: 'ALL' | ReminderCategory;
    status: 'ALL' | ReminderStatus;
    paymentStatus: 'ALL' | 'PAID' | 'PENDING' | 'OVERDUE';
    page: number;
    limit: number;
    sortBy: 'nextRunAt' | 'createdAt' | 'amount' | 'title';
    sortOrder: 'asc' | 'desc';
  }
) {
  const filter: Record<string, unknown> = {
    userId: new mongoose.Types.ObjectId(userId),
    deletedAt: null,
  };

  if (query.category !== 'ALL') {
    filter.category = query.category;
  }

  if (query.status !== 'ALL') {
    filter.status = query.status;
  }

  if (query.search && query.search.trim().length > 0) {
    const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [{ title: regex }, { personName: regex }, { description: regex }];
  }

  const sortDirection = query.sortOrder === 'desc' ? -1 : 1;
  const sortSpec: Record<string, 1 | -1> = {
    [query.sortBy]: sortDirection,
    _id: 1,
  };

  const now = new Date();
  const skip = (query.page - 1) * query.limit;

  // When filtering by derived current-month payment status, resolve current-month occurrences cleanly
  if (query.paymentStatus !== 'ALL') {
    const allMatching = await Reminder.find(filter).sort(sortSpec).lean();
    const occMap = await getCurrentOccurrenceMapForReminders(allMatching, now);

    const enriched = allMatching
      .map((rem) => {
        const key = getOccurrenceKey(now, rem.timezone);
        const occ = occMap.get(`${rem._id.toString()}:${key}`) ?? null;
        return {
          ...rem,
          currentOccurrence: computeCurrentMonthStatus(rem, occ, now),
        };
      })
      .filter((rem) => rem.currentOccurrence.status === query.paymentStatus);

    const total = enriched.length;
    const paged = enriched.slice(skip, skip + query.limit);

    return {
      reminders: paged,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  const [items, total] = await Promise.all([
    Reminder.find(filter).sort(sortSpec).skip(skip).limit(query.limit).lean(),
    Reminder.countDocuments(filter),
  ]);

  const occMap = await getCurrentOccurrenceMapForReminders(items, now);
  const reminders = items.map((rem) => {
    const key = getOccurrenceKey(now, rem.timezone);
    const occ = occMap.get(`${rem._id.toString()}:${key}`) ?? null;
    return {
      ...rem,
      currentOccurrence: computeCurrentMonthStatus(rem, occ, now),
    };
  });

  return {
    reminders,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function getReminderById(userId: string, reminderIdRaw: string) {
  const reminderId = assertValidObjectId(reminderIdRaw, 'reminder ID');
  const reminder = await Reminder.findById(reminderId).lean();

  if (!reminder || reminder.deletedAt !== null) {
    throw new AppError('Reminder not found', 404, 'REMINDER_NOT_FOUND');
  }
  if (reminder.userId.toString() !== userId) {
    throw new AppError('You do not have permission to access this reminder', 403, 'FORBIDDEN');
  }

  const now = new Date();
  const occMap = await getCurrentOccurrenceMapForReminders([reminder], now);
  const key = getOccurrenceKey(now, reminder.timezone);
  const occ = occMap.get(`${reminder._id.toString()}:${key}`) ?? null;

  return {
    ...reminder,
    currentOccurrence: computeCurrentMonthStatus(reminder, occ, now),
  };
}

/**
 * Updates a reminder atomically using optimistic `scheduleVersion` fencing without clearing
 * active scheduler leases (`lockedUntil` / `lockToken`). Incrementing `scheduleVersion` causes any
 * concurrent in-flight scheduler run holding the previous version to abort safely.
 */
export async function updateReminder(
  userId: string,
  reminderIdRaw: string,
  updates: UpdateReminderInput
) {
  const reminderId = assertValidObjectId(reminderIdRaw, 'reminder ID');
  const maxAttempts = 3;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const existing = await Reminder.findById(reminderId).lean();

    if (!existing || existing.deletedAt !== null) {
      throw new AppError('Reminder not found', 404, 'REMINDER_NOT_FOUND');
    }
    if (existing.userId.toString() !== userId) {
      throw new AppError('You do not have permission to update this reminder', 403, 'FORBIDDEN');
    }

    const nextDueDay = updates.dueDay ?? existing.dueDay;
    const nextReminderTime = updates.reminderTime ?? existing.reminderTime;
    const nextTimezone = updates.timezone ?? existing.timezone;
    const nextFrequency = updates.frequency ?? existing.frequency;
    const nextStatus = updates.status ?? existing.status;

    const scheduleChanged =
      updates.dueDay !== undefined ||
      updates.reminderTime !== undefined ||
      updates.timezone !== undefined ||
      updates.frequency !== undefined ||
      (updates.status === 'ACTIVE' && existing.status !== 'ACTIVE');

    const now = new Date();
    const setFields: Record<string, unknown> = { ...updates, status: nextStatus };

    if (scheduleChanged) {
      setFields.nextRunAt = calculateNextRunDate(
        {
          dueDay: nextDueDay,
          reminderTime: nextReminderTime,
          timezone: nextTimezone,
          frequency: nextFrequency,
        },
        now
      );
    }

    const updated: IReminder | null = await Reminder.findOneAndUpdate(
      {
        _id: reminderId,
        userId: existing.userId,
        deletedAt: null,
        ...buildScheduleVersionFilter(existing.scheduleVersion),
      },
      {
        $set: setFields,
        $inc: { scheduleVersion: 1 },
      },
      { new: true, runValidators: true }
    );

    if (updated) {
      const occMap = await getCurrentOccurrenceMapForReminders([updated], now);
      const key = getOccurrenceKey(now, updated.timezone);
      const occ = occMap.get(`${updated._id.toString()}:${key}`) ?? null;

      return {
        ...updated.toJSON(),
        currentOccurrence: computeCurrentMonthStatus(updated, occ, now),
      };
    }
  }

  throw new AppError(
    'Reminder was modified concurrently; please retry',
    409,
    'CONCURRENT_MODIFICATION'
  );
}

/**
 * Pauses or resumes a reminder atomically using `scheduleVersion` fencing without clearing
 * active scheduler leases (`lockedUntil` / `lockToken`).
 */
export async function updateReminderStatus(
  userId: string,
  reminderIdRaw: string,
  status: ReminderStatus
) {
  const reminderId = assertValidObjectId(reminderIdRaw, 'reminder ID');
  const maxAttempts = 3;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const existing = await Reminder.findById(reminderId).lean();

    if (!existing || existing.deletedAt !== null) {
      throw new AppError('Reminder not found', 404, 'REMINDER_NOT_FOUND');
    }
    if (existing.userId.toString() !== userId) {
      throw new AppError('You do not have permission to update this reminder', 403, 'FORBIDDEN');
    }

    const now = new Date();
    const setFields: Record<string, unknown> = { status };
    if (status === 'ACTIVE') {
      setFields.nextRunAt = calculateNextRunDate(existing, now);
    }

    const updated = await Reminder.findOneAndUpdate(
      {
        _id: reminderId,
        userId: existing.userId,
        deletedAt: null,
        ...buildScheduleVersionFilter(existing.scheduleVersion),
      },
      {
        $set: setFields,
        $inc: { scheduleVersion: 1 },
      },
      { new: true, runValidators: true }
    );

    if (updated) {
      const occMap = await getCurrentOccurrenceMapForReminders([updated], now);
      const key = getOccurrenceKey(now, updated.timezone);
      const occ = occMap.get(`${updated._id.toString()}:${key}`) ?? null;

      return {
        ...updated.toJSON(),
        currentOccurrence: computeCurrentMonthStatus(updated, occ, now),
      };
    }
  }

  throw new AppError(
    'Reminder was modified concurrently; please retry',
    409,
    'CONCURRENT_MODIFICATION'
  );
}

/**
 * Soft-deletes a reminder atomically, incrementing `scheduleVersion` so any concurrent
 * scheduler holding a lease aborts before promoting an outbox notification.
 */
export async function softDeleteReminder(userId: string, reminderIdRaw: string) {
  const reminderId = assertValidObjectId(reminderIdRaw, 'reminder ID');
  const existing = await Reminder.findById(reminderId).lean();

  if (!existing || existing.deletedAt !== null) {
    throw new AppError('Reminder not found', 404, 'REMINDER_NOT_FOUND');
  }
  if (existing.userId.toString() !== userId) {
    throw new AppError('You do not have permission to delete this reminder', 403, 'FORBIDDEN');
  }

  const deleted = await Reminder.findOneAndUpdate(
    {
      _id: reminderId,
      userId: existing.userId,
      deletedAt: null,
    },
    {
      $set: { deletedAt: new Date() },
      $inc: { scheduleVersion: 1 },
    },
    { new: true }
  );

  if (!deleted) {
    throw new AppError('Reminder not found', 404, 'REMINDER_NOT_FOUND');
  }

  return {
    id: deleted._id.toString(),
    deletedAt: deleted.deletedAt,
  };
}
