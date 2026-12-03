import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { INotificationOutbox, NotificationOutbox } from '../models/NotificationOutbox.js';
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
  abortedRaceCount: number;
  failedCount: number;
}

export interface SchedulerHooks {
  /**
   * Optional test-only hook invoked right after acquiring the lease (or creating STAGING outbox)
   * to deterministically simulate concurrent user edits/pauses/deletes or lease expiry.
   */
  afterLeaseClaimed?: (reminderId: string, lockToken: string) => Promise<void>;
  afterStagingCreated?: (reminderId: string, lockToken: string) => Promise<void>;
}

const MAX_BATCHES_PER_TICK = 1000;
const LEASE_DURATION_MS = 30_000;

async function releaseOwnedLease(reminderId: mongoose.Types.ObjectId, lockToken: string): Promise<void> {
  await Reminder.updateOne(
    { _id: reminderId, lockToken },
    { $set: { lockedUntil: null, lockToken: null } }
  );
}

async function cleanupAbortedStaging(
  lockToken: string,
  stagingOutboxId: mongoose.Types.ObjectId | null,
  createdOccurrenceId: mongoose.Types.ObjectId | null
): Promise<void> {
  let deletedOurStaging = false;
  if (stagingOutboxId) {
    const res = await NotificationOutbox.deleteOne({
      _id: stagingOutboxId,
      status: 'STAGING',
      stagingLockToken: lockToken,
    });
    deletedOurStaging = res.deletedCount === 1;
  }
  // Only remove a freshly created PENDING occurrence if this exact lease still owned the
  // uncommitted STAGING outbox (prevents a stalled scheduler from deleting a successor's row).
  if (createdOccurrenceId && deletedOurStaging) {
    await PaymentOccurrence.deleteOne({
      _id: createdOccurrenceId,
      status: 'PENDING',
    });
  }
}

/**
 * Queries due monthly reminders using the indexed (status, deletedAt, nextRunAt, lockedUntil) query,
 * acquires an exclusive lease with a unique `lockToken`, checks `scheduleVersion`, writes a
 * `STAGING` outbox entry, atomically advances `nextRunAt` only if `lockToken` and `scheduleVersion`
 * still match, and then promotes the outbox entry to `PENDING`.
 *
 * If the user modified, paused, or deleted the reminder (or another scheduler stole an expired lease)
 * at any point before the fenced commit succeeds, this scheduler aborts without promoting any
 * notification and without overwriting newer user edits.
 */
export async function runSchedulerTick(
  referenceNow: Date = new Date(),
  batchSize: number = env.SCHEDULER_BATCH_SIZE,
  hooks?: SchedulerHooks
): Promise<SchedulerTickSummary> {
  let claimedCount = 0;
  let outboxCreatedCount = 0;
  let skippedPaidCount = 0;
  let abortedRaceCount = 0;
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
      const lockToken = crypto.randomUUID();
      const leaseExpiry = new Date(referenceNow.getTime() + LEASE_DURATION_MS);

      // Atomic conditional lease acquisition with unique fencing token
      const claimed = await Reminder.findOneAndUpdate(
        {
          _id: candidate._id,
          status: 'ACTIVE',
          deletedAt: null,
          nextRunAt: { $lte: referenceNow },
          $or: [{ lockedUntil: null }, { lockedUntil: { $lte: referenceNow } }],
        },
        {
          $set: { lockedUntil: leaseExpiry, lockToken },
        },
        { new: true }
      );

      if (!claimed) {
        continue;
      }

      claimedCount += 1;
      const dueAtUtc = new Date(claimed.nextRunAt);
      const claimedScheduleVersion = claimed.scheduleVersion ?? 1;

      let stagingOutboxId: mongoose.Types.ObjectId | null = null;
      let createdOccurrenceId: mongoose.Types.ObjectId | null = null;

      try {
        if (hooks?.afterLeaseClaimed) {
          await hooks.afterLeaseClaimed(claimed._id.toString(), lockToken);
        }

        // Pre-write lease + scheduleVersion verification: abort immediately if user modified/paused/deleted
        const stillValid = await Reminder.findOne({
          _id: claimed._id,
          lockToken,
          status: 'ACTIVE',
          deletedAt: null,
          scheduleVersion: claimedScheduleVersion,
          nextRunAt: dueAtUtc,
        }).lean();

        if (!stillValid) {
          abortedRaceCount += 1;
          await releaseOwnedLease(claimed._id, lockToken);
          continue;
        }

        const occurrenceKey = getOccurrenceKey(dueAtUtc, stillValid.timezone);

        let occurrence = await PaymentOccurrence.findOne({
          reminderId: claimed._id,
          occurrenceKey,
        });

        if (!occurrence) {
          try {
            occurrence = await PaymentOccurrence.create({
              userId: stillValid.userId,
              reminderId: claimed._id,
              occurrenceKey,
              dueDate: dueAtUtc,
              amountDue: stillValid.amount,
              amountPaid: null,
              currency: stillValid.currency,
              status: 'PENDING',
              paidAt: null,
            });
            createdOccurrenceId = occurrence._id;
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

        let stagingOutbox: INotificationOutbox | null = null;
        let outboxAlreadyCommitted = false;

        if (occurrence && occurrence.status === 'PAID') {
          skippedPaidCount += 1;
        } else {
          const outboxPayload = {
            title: stillValid.title,
            category: stillValid.category,
            personName: stillValid.personName,
            amount: stillValid.amount,
            currency: stillValid.currency,
            dueDay: stillValid.dueDay,
            reminderTime: stillValid.reminderTime,
            timezone: stillValid.timezone,
            dueAtUtc: dueAtUtc.toISOString(),
          };

          try {
            stagingOutbox = await NotificationOutbox.create({
              reminderId: claimed._id,
              userId: stillValid.userId,
              occurrenceKey,
              notificationType: 'MONTHLY_DUE',
              channel: stillValid.notificationChannel,
              payload: outboxPayload,
              scheduleVersion: claimedScheduleVersion,
              stagingLockToken: lockToken,
              status: 'STAGING',
              attempts: 0,
            });
            stagingOutboxId = stagingOutbox._id;
          } catch (err) {
            if (!isDuplicateKeyError(err)) {
              throw err;
            }
            const existingOutbox = await NotificationOutbox.findOne({
              reminderId: claimed._id,
              occurrenceKey,
              notificationType: 'MONTHLY_DUE',
            });

            if (existingOutbox && existingOutbox.status === 'STAGING') {
              // Recover an abandoned STAGING row from a crashed prior scheduler
              stagingOutbox = await NotificationOutbox.findOneAndUpdate(
                { _id: existingOutbox._id, status: 'STAGING' },
                {
                  $set: {
                    channel: stillValid.notificationChannel,
                    payload: outboxPayload,
                    scheduleVersion: claimedScheduleVersion,
                    stagingLockToken: lockToken,
                  },
                },
                { new: true }
              );
              stagingOutboxId = stagingOutbox?._id ?? null;
            } else if (existingOutbox) {
              outboxAlreadyCommitted = true;
            }
          }
        }

        if (hooks?.afterStagingCreated) {
          await hooks.afterStagingCreated(claimed._id.toString(), lockToken);
        }

        const advanceRef = new Date(Math.max(referenceNow.getTime(), dueAtUtc.getTime()));
        const newNextRunAt = calculateNextRunDate(stillValid, advanceRef);

        // Fenced atomic advance: succeeds ONLY if we still hold `lockToken` AND user hasn't
        // modified, paused, or deleted the reminder (`scheduleVersion`, `status`, `deletedAt`, `nextRunAt`).
        const advanceResult = await Reminder.updateOne(
          {
            _id: claimed._id,
            lockToken,
            scheduleVersion: claimedScheduleVersion,
            status: 'ACTIVE',
            deletedAt: null,
            nextRunAt: dueAtUtc,
          },
          {
            $set: {
              nextRunAt: newNextRunAt,
              lockedUntil: null,
              lockToken: null,
            },
          }
        );

        if (advanceResult.modifiedCount === 0) {
          abortedRaceCount += 1;
          await cleanupAbortedStaging(lockToken, stagingOutboxId, createdOccurrenceId);
          await releaseOwnedLease(claimed._id, lockToken);
          continue;
        }

        // Only promote STAGING -> PENDING after Reminder advance succeeds
        if (stagingOutbox && !outboxAlreadyCommitted) {
          const promoted = await NotificationOutbox.updateOne(
            {
              _id: stagingOutbox._id,
              status: 'STAGING',
              stagingLockToken: lockToken,
            },
            {
              $set: {
                status: 'PENDING',
                stagingLockToken: null,
              },
            }
          );
          if (promoted.modifiedCount === 1) {
            outboxCreatedCount += 1;
          }
        }
      } catch (err) {
        failedCount += 1;
        logger.error('Failed processing claimed reminder in scheduler', {
          reminderId: claimed._id.toString(),
          error: err instanceof Error ? err.message : String(err),
        });
        await cleanupAbortedStaging(lockToken, stagingOutboxId, createdOccurrenceId).catch(() => {});
        await releaseOwnedLease(claimed._id, lockToken);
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
    abortedRaceCount,
    failedCount,
  };
}
