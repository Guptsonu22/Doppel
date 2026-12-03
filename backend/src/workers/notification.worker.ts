import { Job, Worker } from 'bullmq';
import { pathToFileURL } from 'node:url';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { createRedisConnection } from '../config/redis.js';
import {
  NOTIFICATION_QUEUE_NAME,
  NotificationJobData,
} from '../queues/notification.queue.js';
import {
  markOutboxDeadLettered,
  processNotificationJob,
} from './notification.processor.js';

export function createNotificationWorker() {
  const connection = createRedisConnection('bullmq-worker');

  const worker = new Worker<NotificationJobData>(
    NOTIFICATION_QUEUE_NAME,
    async (job: Job<NotificationJobData>) => {
      return processNotificationJob(job.data, job.attemptsMade);
    },
    {
      connection,
      concurrency: env.WORKER_CONCURRENCY,
      limiter: {
        max: env.WORKER_RATE_LIMIT_MAX,
        duration: env.WORKER_RATE_LIMIT_DURATION_MS,
      },
    }
  );

  worker.on('completed', (job, result) => {
    logger.info('Notification job completed', {
      jobId: job.id,
      reminderId: job.data.reminderId,
      occurrenceKey: job.data.occurrenceKey,
      result,
    });
  });

  worker.on('failed', async (job, err) => {
    const maxAttempts = job?.opts.attempts ?? 1;
    const exhausted = job ? job.attemptsMade >= maxAttempts : false;
    logger.error('Notification job failed', {
      jobId: job?.id,
      reminderId: job?.data.reminderId,
      attemptsMade: job?.attemptsMade,
      maxAttempts,
      exhausted,
      error: err.message,
    });

    if (job && exhausted) {
      await markOutboxDeadLettered(job.data.outboxId, err.message);
    }
  });

  worker.on('error', (err) => {
    logger.error('Notification worker error', { error: err.message });
  });

  const close = async () => {
    await worker.close();
    await connection.quit().catch(() => {
      connection.disconnect();
    });
  };

  return { worker, close };
}

async function runWorkerMain(): Promise<void> {
  await connectDatabase();
  const { close } = createNotificationWorker();

  logger.info('Notification worker started', {
    queue: NOTIFICATION_QUEUE_NAME,
    concurrency: env.WORKER_CONCURRENCY,
    rateLimitMax: env.WORKER_RATE_LIMIT_MAX,
    rateLimitDurationMs: env.WORKER_RATE_LIMIT_DURATION_MS,
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Shutting down notification worker', { signal });
    await close();
    await disconnectDatabase();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

const isEntryPoint =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntryPoint) {
  runWorkerMain().catch((err) => {
    logger.error('Failed to start notification worker', {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  });
}
