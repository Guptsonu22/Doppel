import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { NotificationOutbox } from '../models/NotificationOutbox.js';
import { Reminder } from '../models/Reminder.js';
import { enqueueNotificationJob } from '../queues/notification.queue.js';

export interface DispatcherTickSummary {
  dispatchedCount: number;
  skippedCount: number;
  recoveredStagingCount: number;
  failedEnqueueCount: number;
}

/**
 * Recovers orphaned STAGING outbox entries older than 35 seconds (longer than the 30s scheduler lease)
 * if the scheduler crashed after advancing `nextRunAt` but before promoting STAGING -> PENDING.
 * If the reminder was paused/deleted or `nextRunAt` never advanced, safely marks SKIPPED or cleans up.
 */
async function recoverOrphanedStagingOutbox(now: Date): Promise<number> {
  const staleStagingCutoff = new Date(now.getTime() - 35_000);
  const orphans = await NotificationOutbox.find({
    status: 'STAGING',
    updatedAt: { $lt: staleStagingCutoff },
  })
    .limit(50)
    .lean();

  let recovered = 0;

  for (const orphan of orphans) {
    const reminder = await Reminder.findById(orphan.reminderId)
      .select('status deletedAt nextRunAt scheduleVersion lockedUntil')
      .lean();

    if (!reminder || reminder.deletedAt !== null || reminder.status !== 'ACTIVE') {
      await NotificationOutbox.deleteOne({ _id: orphan._id, status: 'STAGING' });
      continue;
    }

    const dueAtMs = orphan.payload?.dueAtUtc ? new Date(orphan.payload.dueAtUtc).getTime() : NaN;
    if (Number.isNaN(dueAtMs)) {
      await NotificationOutbox.deleteOne({ _id: orphan._id, status: 'STAGING' });
      continue;
    }
    const reminderNextMs = new Date(reminder.nextRunAt).getTime();
    const lockExpired = !reminder.lockedUntil || new Date(reminder.lockedUntil).getTime() <= now.getTime();

    if (lockExpired && reminderNextMs > dueAtMs && (reminder.scheduleVersion ?? 1) === (orphan.scheduleVersion ?? 1)) {
      const promoted = await NotificationOutbox.updateOne(
        { _id: orphan._id, status: 'STAGING' },
        { $set: { status: 'PENDING', stagingLockToken: null } }
      );
      if (promoted.modifiedCount === 1) {
        recovered += 1;
      }
    } else if (lockExpired && (reminder.scheduleVersion ?? 1) !== (orphan.scheduleVersion ?? 1)) {
      await NotificationOutbox.deleteOne({ _id: orphan._id, status: 'STAGING' });
    }
  }

  return recovered;
}

/**
 * Polls pending outbox events (and recovers stale PROCESSING locks > 60s old),
 * verifies reminder is still active and not deleted, and pushes lightweight jobs to BullMQ.
 */
export async function runOutboxDispatcherTick(
  batchSize: number = env.DISPATCHER_BATCH_SIZE,
  now: Date = new Date()
): Promise<DispatcherTickSummary> {
  const recoveredStagingCount = await recoverOrphanedStagingOutbox(now);

  let dispatchedCount = 0;
  let skippedCount = 0;
  let failedEnqueueCount = 0;

  const staleLockCutoff = new Date(now.getTime() - 60_000);

  for (let i = 0; i < batchSize; i += 1) {
    const outbox = await NotificationOutbox.findOneAndUpdate(
      {
        $or: [
          { status: 'PENDING' },
          { status: 'PROCESSING', lockedAt: { $lt: staleLockCutoff } },
        ],
      },
      {
        $set: { status: 'PROCESSING', lockedAt: now },
        $inc: { attempts: 1 },
      },
      {
        sort: { createdAt: 1 },
        new: true,
      }
    );

    if (!outbox) {
      break;
    }

    try {
      const reminder = await Reminder.findById(outbox.reminderId)
        .select('status deletedAt notificationChannel')
        .lean();

      if (!reminder || reminder.deletedAt !== null || reminder.status !== 'ACTIVE') {
        await NotificationOutbox.updateOne(
          { _id: outbox._id },
          {
            $set: {
              status: 'SKIPPED',
              lockedAt: null,
              lastError: 'Skipped dispatch because reminder was paused or deleted',
            },
          }
        );
        skippedCount += 1;
        continue;
      }

      await enqueueNotificationJob({
        outboxId: outbox._id.toString(),
        reminderId: outbox.reminderId.toString(),
        userId: outbox.userId.toString(),
        occurrenceKey: outbox.occurrenceKey,
        notificationType: outbox.notificationType,
        channel: reminder.notificationChannel ?? outbox.channel,
      });

      await NotificationOutbox.updateOne(
        { _id: outbox._id },
        {
          $set: {
            status: 'DISPATCHED',
            lockedAt: null,
            lastError: null,
          },
        }
      );
      dispatchedCount += 1;
    } catch (err) {
      failedEnqueueCount += 1;
      const errMessage = err instanceof Error ? err.message : String(err);
      logger.error('Failed to dispatch outbox event to BullMQ', {
        outboxId: outbox._id.toString(),
        error: errMessage,
      });

      const nextStatus = outbox.attempts >= 5 ? 'FAILED' : 'PENDING';
      await NotificationOutbox.updateOne(
        { _id: outbox._id },
        {
          $set: {
            status: nextStatus,
            lockedAt: null,
            lastError: errMessage,
          },
        }
      );
    }
  }

  return {
    dispatchedCount,
    skippedCount,
    recoveredStagingCount,
    failedEnqueueCount,
  };
}
