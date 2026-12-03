import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { closeNotificationQueue } from '../queues/notification.queue.js';
import { runOutboxDispatcherTick } from './dispatcher.js';
import { runSchedulerTick } from './scheduler.js';

async function startSchedulerProcess(): Promise<void> {
  await connectDatabase();

  let isShuttingDown = false;
  let isScheduling = false;
  let isDispatching = false;

  const executeSchedule = async () => {
    if (isShuttingDown || isScheduling) return;
    isScheduling = true;
    try {
      const summary = await runSchedulerTick(new Date(), env.SCHEDULER_BATCH_SIZE);
      if (summary.claimedCount > 0) {
        logger.info('Scheduler tick completed', { ...summary });
        // Promptly trigger outbox dispatch when new due events were created
        void executeDispatch();
      }
    } catch (err) {
      logger.error('Scheduler tick error', {
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      isScheduling = false;
    }
  };

  const executeDispatch = async () => {
    if (isShuttingDown || isDispatching) return;
    isDispatching = true;
    try {
      const summary = await runOutboxDispatcherTick(env.DISPATCHER_BATCH_SIZE, new Date());
      if (
        summary.dispatchedCount > 0 ||
        summary.skippedCount > 0 ||
        summary.failedEnqueueCount > 0
      ) {
        logger.info('Outbox dispatcher tick completed', { ...summary });
      }
    } catch (err) {
      logger.error('Outbox dispatcher error', {
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      isDispatching = false;
    }
  };

  logger.info('Scheduler & Outbox Dispatcher started', {
    schedulerIntervalMs: env.SCHEDULER_POLL_INTERVAL_MS,
    dispatcherIntervalMs: env.DISPATCHER_POLL_INTERVAL_MS,
  });

  // Initial immediate sweep
  await executeSchedule();
  await executeDispatch();

  const schedulerTimer = setInterval(() => void executeSchedule(), env.SCHEDULER_POLL_INTERVAL_MS);
  const dispatcherTimer = setInterval(() => void executeDispatch(), env.DISPATCHER_POLL_INTERVAL_MS);

  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logger.info('Shutting down scheduler process', { signal });
    clearInterval(schedulerTimer);
    clearInterval(dispatcherTimer);
    await closeNotificationQueue();
    await disconnectDatabase();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

startSchedulerProcess().catch((err) => {
  logger.error('Failed to start scheduler process', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
