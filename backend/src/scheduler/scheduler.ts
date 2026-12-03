import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { NotificationOutbox } from '../models/NotificationOutbox.js';
import { PaymentOccurrence } from '../models/PaymentOccurrence.js';
import { Reminder } from '../models/Reminder.js';
import { calculateNextRunDate, getOccurrenceKey } from '../utils/dateCalc.js';

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: unknown }).code === 11000
  );
}

export interface SchedulerTickSummary {
  claimedCount: number;
  outboxCreatedCount: number;
  skippedPaidCount: number;
  failedCount: number;
}

const MAX_BATCHES_PER_TICK = 1000;

/**
 * Queries due monthly reminders using the indexed (status, deletedAt, nextRunAt, lockedUntil) query,
 * claims each reminder with an atomic conditional lease update, idempotently writes the
 * occurrence & outbox records, and advances `nextRunAt` to the following month.
 *
 * Tracks attempted IDs within a single tick so a malformed/failing record never causes
 * an infinite loop inside `runSchedulerTick`.
 */
export async function runSchedulerTick(
  referenceNow: Date = new Date(),
  batchSize: number = env.SCHEDULER_BATCH_SIZE
): Promise<SchedulerTickSummary> {
  let claimedCount = 0;
  let outboxCreatedCount = 0;
  let skippedPaidCount = 0;
  let failedCount = 0;

  const attemptedIds = new Set<string>();

  for (let batchNum = 0; batchNum < MAX_BATCHES_PER_TICK; batchNum += 1) {
    const queryFilter: Record<string, unknown> = {
      status: 'ACTIVE',
      deletedAt: null,
      nextRunAt: { $lte: referenceNow },
      $or: [{ lockedUntil: null }, { lockedUntil: { $lte: referenceNow } }],
    };

    if (attemptedIds.size > 0) {
      queryFilter._id = {
        $nin: Array.from(attemptedIds).map((id) => new mongoose.Types.ObjectId(id)),
      };
    }

    const candidates = await Reminder.find(queryFilter)
      .sort({ nextRunAt: 1 })
      .limit(batchSize)
      .select('_id nextRunAt')
      .lean();

    if (candidates.length === 0) {
      break;
    }

    for (const candidate of candidates) {
      attemptedIds.add(candidate._id.toString());
      const leaseExpiry = new Date(referenceNow.getTime() + 30_000);

      // Atomic conditional claim prevents multiple scheduler instances from double-processing
      const claimed = await Reminder.findOneAndUpdate(
        {
          _id: candidate._id,
          status: 'ACTIVE',
          deletedAt: null,
          nextRunAt: { $lte: referenceNow },
          $or: [{ lockedUntil: null }, { lockedUntil: { $lte: referenceNow } }],
        },
        {
          $set: { lockedUntil: leaseExpiry },
        },
        { new: true }
      );

      if (!claimed) {
        continue;
      }

      claimedCount += 1;
      const dueAtUtc = new Date(claimed.nextRunAt);

      try {
        const occurrenceKey = getOccurrenceKey(dueAtUtc, claimed.timezone);

        let occurrence = await PaymentOccurrence.findOne({
          reminderId: claimed._id,
          occurrenceKey,
        });

        if (!occurrence) {
          try {
            occurrence = await PaymentOccurrence.create({
              userId: claimed.userId,
              reminderId: claimed._id,
              occurrenceKey,
              dueDate: dueAtUtc,
              amountDue: claimed.amount,
              amountPaid: null,
              currency: claimed.currency,
              status: 'PENDING',
              paidAt: null,
            });
          } catch (err) {
            if (isDuplicateKeyError(err)) {
              occurrence = await PaymentOccurrence.findOne({
                reminderId: claimed._id,
                occurrenceKey,
              });
            } else {
              throw err;
            }
          }
        }

        if (occurrence && occurrence.status === 'PAID') {
          skippedPaidCount += 1;
        } else {
          try {
            await NotificationOutbox.create({
              reminderId: claimed._id,
              userId: claimed.userId,
              occurrenceKey,
              notificationType: 'MONTHLY_DUE',
              channel: claimed.notificationChannel,
              payload: {
                title: claimed.title,
                category: claimed.category,
                personName: claimed.personName,
                amount: claimed.amount,
                currency: claimed.currency,
                dueDay: claimed.dueDay,
                reminderTime: claimed.reminderTime,
                timezone: claimed.timezone,
                dueAtUtc: dueAtUtc.toISOString(),
              },
              status: 'PENDING',
              attempts: 0,
            });
            outboxCreatedCount += 1;
          } catch (err) {
            if (!isDuplicateKeyError(err)) {
              throw err;
            }
          }
        }

        const advanceRef = new Date(Math.max(referenceNow.getTime(), dueAtUtc.getTime()));
        const newNextRunAt = calculateNextRunDate(claimed, advanceRef);

        // Only update nextRunAt if the user didn't concurrently edit it while lease was held
        await Reminder.updateOne(
          { _id: claimed._id, nextRunAt: dueAtUtc },
          { $set: { nextRunAt: newNextRunAt, lockedUntil: null } }
        );
        await Reminder.updateOne(
          { _id: claimed._id, lockedUntil: leaseExpiry },
          { $set: { lockedUntil: null } }
        );
      } catch (err) {
        failedCount += 1;
        logger.error('Failed processing claimed reminder in scheduler', {
          reminderId: claimed._id.toString(),
          error: err instanceof Error ? err.message : String(err),
        });
        await Reminder.updateOne(
          { _id: claimed._id, lockedUntil: leaseExpiry },
          { $set: { lockedUntil: null } }
        );
      }
    }

    if (candidates.length < batchSize) {
      break;
    }
  }

  return {
    claimedCount,
    outboxCreatedCount,
    skippedPaidCount,
    failedCount,
  };
}
