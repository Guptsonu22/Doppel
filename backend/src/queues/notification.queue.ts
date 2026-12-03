import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import { createRedisConnection } from '../config/redis.js';
import type { NotificationType } from '../models/NotificationOutbox.js';
import type { NotificationChannel } from '../models/Reminder.js';

export const NOTIFICATION_QUEUE_NAME = 'reminder-notifications';

export interface NotificationJobData {
  outboxId: string;
  reminderId: string;
  userId: string;
  occurrenceKey: string;
  notificationType: NotificationType;
  channel: NotificationChannel;
}

let queueRedis: Redis | null = null;
let notificationQueue: Queue<NotificationJobData> | null = null;

export function getNotificationQueue(): Queue<NotificationJobData> {
  if (!notificationQueue) {
    queueRedis = createRedisConnection('bullmq-producer');
    notificationQueue = new Queue<NotificationJobData>(NOTIFICATION_QUEUE_NAME, {
      connection: queueRedis,
      defaultJobOptions: {
        attempts: 5,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: {
          count: 1000,
        },
        removeOnFail: false,
      },
    });
  }
  return notificationQueue;
}

export async function enqueueNotificationJob(data: NotificationJobData): Promise<string> {
  const queue = getNotificationQueue();
  // BullMQ v5 prohibits ":" in custom job IDs; "_" safely enforces deterministic deduplication
  const jobId = `reminder_${data.reminderId}_${data.occurrenceKey}_${data.notificationType}`;
  const job = await queue.add('send-reminder-notification', data, { jobId });
  return job.id ?? jobId;
}

export async function closeNotificationQueue(): Promise<void> {
  if (notificationQueue) {
    await notificationQueue.close();
    notificationQueue = null;
  }
  if (queueRedis) {
    await queueRedis.quit().catch(() => {
      queueRedis?.disconnect();
    });
    queueRedis = null;
  }
}
