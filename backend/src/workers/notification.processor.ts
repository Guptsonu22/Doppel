import { logger } from '../config/logger.js';
import {
  DeliveryStatus,
  INotificationDelivery,
  NotificationDelivery,
} from '../models/NotificationDelivery.js';
import { NotificationOutbox } from '../models/NotificationOutbox.js';
import { PaymentOccurrence } from '../models/PaymentOccurrence.js';
import { NotificationChannel, Reminder } from '../models/Reminder.js';
import type { NotificationJobData } from '../queues/notification.queue.js';
import { getNotificationProvider } from '../services/notificationProvider.js';
import { isValidObjectIdString } from '../utils/objectId.js';

export interface ProcessedJobResult {
  action: 'SENT' | 'SKIPPED_DELETED_OR_PAUSED' | 'SKIPPED_ALREADY_PAID' | 'SKIPPED_DUPLICATE';
  deliveryId?: string;
  providerMessageId?: string | null;
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: unknown }).code === 11000
  );
}

async function upsertDeliverySafely(
  filter: {
    reminderId: unknown;
    occurrenceKey: string;
    channel: NotificationChannel;
  },
  updateFields: {
    outboxId: unknown;
    userId: unknown;
    notificationType: string;
    status: DeliveryStatus;
    providerName: string;
    providerMessageId?: string | null;
    errorMessage: string | null;
    sentAt?: Date;
    attempts: number;
  }
): Promise<INotificationDelivery | null> {
  try {
    return await NotificationDelivery.findOneAndUpdate(
      filter,
      { $set: updateFields },
      { upsert: true, new: true }
    );
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      return await NotificationDelivery.findOneAndUpdate(
        filter,
        { $set: updateFields },
        { new: true }
      );
    }
    throw err;
  }
}

/**
 * Idempotently processes a single notification job:
 * 1. Verifies the reminder still exists, is ACTIVE, and is not soft-deleted.
 * 2. Verifies the monthly payment occurrence has not already been PAID.
 * 3. Verifies no prior successful delivery exists for (reminderId, occurrenceKey, channel).
 * 4. Calls the configured NotificationProvider and records the result in NotificationDeliveries.
 */
export async function processNotificationJob(
  data: NotificationJobData,
  attemptsMade = 0
): Promise<ProcessedJobResult> {
  if (!isValidObjectIdString(data.reminderId)) {
    logger.warn('Skipping notification job with invalid reminderId', {
      reminderId: data.reminderId,
    });
    return { action: 'SKIPPED_DELETED_OR_PAUSED' };
  }

  const reminder = await Reminder.findById(data.reminderId).lean();

  if (!reminder || reminder.deletedAt !== null || reminder.status !== 'ACTIVE') {
    logger.info('Skipping notification for deleted or paused reminder', {
      reminderId: data.reminderId,
      occurrenceKey: data.occurrenceKey,
    });
    return { action: 'SKIPPED_DELETED_OR_PAUSED' };
  }

  const occurrence = await PaymentOccurrence.findOne({
    reminderId: reminder._id,
    occurrenceKey: data.occurrenceKey,
  }).lean();

  if (occurrence && occurrence.status === 'PAID') {
    logger.info('Skipping notification because occurrence is already PAID', {
      reminderId: data.reminderId,
      occurrenceKey: data.occurrenceKey,
    });
    return { action: 'SKIPPED_ALREADY_PAID' };
  }

  const existingDelivery = await NotificationDelivery.findOne({
    reminderId: reminder._id,
    occurrenceKey: data.occurrenceKey,
    channel: data.channel,
  }).lean();

  if (
    existingDelivery &&
    (existingDelivery.status === 'MOCK_DELIVERED' || existingDelivery.status === 'SENT')
  ) {
    logger.info('Idempotent skip: delivery already recorded', {
      reminderId: data.reminderId,
      occurrenceKey: data.occurrenceKey,
      channel: data.channel,
    });
    return {
      action: 'SKIPPED_DUPLICATE',
      deliveryId: existingDelivery._id.toString(),
      providerMessageId: existingDelivery.providerMessageId,
    };
  }

  const outbox = isValidObjectIdString(data.outboxId)
    ? await NotificationOutbox.findById(data.outboxId).lean()
    : null;
  const provider = getNotificationProvider();
  const currentAttempt = attemptsMade + 1;

  let deliveryResult;
  try {
    deliveryResult = await provider.send({
      reminderId: reminder._id.toString(),
      userId: reminder.userId.toString(),
      occurrenceKey: data.occurrenceKey,
      channel: data.channel,
      title: reminder.title,
      category: reminder.category,
      personName: reminder.personName,
      amount: reminder.amount,
      currency: reminder.currency,
      dueAtUtc: outbox?.payload?.dueAtUtc ?? reminder.nextRunAt.toISOString(),
      timezone: reminder.timezone,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await upsertDeliverySafely(
      {
        reminderId: reminder._id,
        occurrenceKey: data.occurrenceKey,
        channel: data.channel,
      },
      {
        outboxId: outbox?._id ?? null,
        userId: reminder.userId,
        notificationType: data.notificationType,
        status: 'FAILED',
        providerName: provider.name,
        errorMessage: errMsg,
        attempts: currentAttempt,
      }
    );
    throw err;
  }

  if (!deliveryResult.success) {
    const errMsg = deliveryResult.errorMessage ?? 'Notification provider reported delivery failure';
    await upsertDeliverySafely(
      {
        reminderId: reminder._id,
        occurrenceKey: data.occurrenceKey,
        channel: data.channel,
      },
      {
        outboxId: outbox?._id ?? null,
        userId: reminder.userId,
        notificationType: data.notificationType,
        status: 'FAILED',
        providerName: deliveryResult.providerName,
        providerMessageId: deliveryResult.providerMessageId,
        errorMessage: errMsg,
        attempts: currentAttempt,
      }
    );
    throw new Error(errMsg);
  }

  const deliveryDoc = await upsertDeliverySafely(
    {
      reminderId: reminder._id,
      occurrenceKey: data.occurrenceKey,
      channel: data.channel,
    },
    {
      outboxId: outbox?._id ?? null,
      userId: reminder.userId,
      notificationType: data.notificationType,
      status: deliveryResult.isMock ? 'MOCK_DELIVERED' : 'SENT',
      providerName: deliveryResult.providerName,
      providerMessageId: deliveryResult.providerMessageId,
      errorMessage: null,
      sentAt: new Date(),
      attempts: currentAttempt,
    }
  );

  return {
    action: 'SENT',
    deliveryId: deliveryDoc?._id.toString(),
    providerMessageId: deliveryDoc?.providerMessageId ?? deliveryResult.providerMessageId,
  };
}

export async function markOutboxDeadLettered(outboxId: string, errorMessage: string): Promise<void> {
  if (!isValidObjectIdString(outboxId)) return;
  await NotificationOutbox.updateOne(
    { _id: outboxId },
    { $set: { status: 'FAILED', lastError: errorMessage, lockedAt: null } }
  );
}
