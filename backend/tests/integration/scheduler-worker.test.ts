import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NotificationDelivery } from '../../src/models/NotificationDelivery.js';
import { NotificationOutbox } from '../../src/models/NotificationOutbox.js';
import { PaymentOccurrence } from '../../src/models/PaymentOccurrence.js';
import { Reminder } from '../../src/models/Reminder.js';
import { User } from '../../src/models/User.js';
import {
  closeNotificationQueue,
  getNotificationQueue,
} from '../../src/queues/notification.queue.js';
import { runOutboxDispatcherTick } from '../../src/scheduler/dispatcher.js';
import { runSchedulerTick } from '../../src/scheduler/scheduler.js';
import {
  MockNotificationProvider,
  NotificationMessage,
  NotificationProvider,
  setNotificationProvider,
} from '../../src/services/notificationProvider.js';
import {
  markOutboxDeadLettered,
  processNotificationJob,
} from '../../src/workers/notification.processor.js';
import { createNotificationWorker } from '../../src/workers/notification.worker.js';
import { clearTestDb, setupTestDb, teardownTestDb } from '../helpers/testDb.js';

describe('Scheduler, Outbox, BullMQ Queue & Notification Worker Tests', () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    setNotificationProvider(new MockNotificationProvider());
    const queue = getNotificationQueue();
    await queue.obliterate({ force: true });
  });

  afterAll(async () => {
    await closeNotificationQueue();
    await teardownTestDb();
  });

  it('prevents duplicate outbox creation across concurrent scheduler ticks and skips paused/deleted reminders', async () => {
    const user = await User.create({
      name: 'Sched User',
      email: 'sched@example.com',
      passwordHash: 'hash',
      timezone: 'Asia/Kolkata',
    });

    const dueAt = new Date('2026-12-05T03:30:00.000Z'); // 2026-12-05 09:00 IST

    const activeRem = await Reminder.create({
      userId: user._id,
      title: 'Cook Salary',
      category: 'STAFF_SALARY',
      amount: 4000,
      currency: 'INR',
      dueDay: 5,
      reminderTime: '09:00',
      timezone: 'Asia/Kolkata',
      status: 'ACTIVE',
      nextRunAt: dueAt,
    });

    await Reminder.create({
      userId: user._id,
      title: 'Paused Gym',
      category: 'OTHER',
      amount: 1500,
      dueDay: 5,
      reminderTime: '09:00',
      timezone: 'Asia/Kolkata',
      status: 'PAUSED',
      nextRunAt: dueAt,
    });

    await Reminder.create({
      userId: user._id,
      title: 'Deleted Maid',
      category: 'STAFF_SALARY',
      amount: 2000,
      dueDay: 5,
      reminderTime: '09:00',
      timezone: 'Asia/Kolkata',
      status: 'ACTIVE',
      nextRunAt: dueAt,
      deletedAt: new Date(),
    });

    const evalTime = new Date('2026-12-05T03:30:05.000Z');

    // Run two concurrent scheduler ticks simulating 2 horizontal scheduler instances
    const [res1, res2] = await Promise.all([
      runSchedulerTick(evalTime),
      runSchedulerTick(evalTime),
    ]);

    expect(res1.outboxCreatedCount + res2.outboxCreatedCount).toBe(1);

    const outboxes = await NotificationOutbox.find({ reminderId: activeRem._id });
    expect(outboxes).toHaveLength(1);
    expect(outboxes[0].occurrenceKey).toBe('2026-12');

    const refreshed = await Reminder.findById(activeRem._id);
    expect(refreshed?.nextRunAt.toISOString()).toBe('2027-01-05T03:30:00.000Z');
  });

  it('skips emitting notification when occurrence is already PAID while still advancing nextRunAt', async () => {
    const user = await User.create({
      name: 'Early Payer',
      email: 'early@example.com',
      passwordHash: 'hash',
      timezone: 'Asia/Kolkata',
    });

    const dueAt = new Date('2026-12-05T03:30:00.000Z');
    const rem = await Reminder.create({
      userId: user._id,
      title: 'House Rent',
      category: 'RENT',
      amount: 24000,
      dueDay: 5,
      reminderTime: '09:00',
      timezone: 'Asia/Kolkata',
      status: 'ACTIVE',
      nextRunAt: dueAt,
    });

    await PaymentOccurrence.create({
      userId: user._id,
      reminderId: rem._id,
      occurrenceKey: '2026-12',
      dueDate: dueAt,
      amountDue: 24000,
      amountPaid: 24000,
      status: 'PAID',
      paidAt: new Date('2026-12-03T05:00:00Z'),
    });

    const tick = await runSchedulerTick(new Date('2026-12-05T03:31:00Z'));
    expect(tick.skippedPaidCount).toBe(1);
    expect(tick.outboxCreatedCount).toBe(0);

    const refreshed = await Reminder.findById(rem._id);
    expect(refreshed?.nextRunAt.toISOString()).toBe('2027-01-05T03:30:00.000Z');
  });

  it('retries transient provider errors via BullMQ worker and records delivery on success', async () => {
    const user = await User.create({
      name: 'Worker User',
      email: 'worker@example.com',
      passwordHash: 'hash',
      timezone: 'Asia/Kolkata',
    });

    const dueAt = new Date('2026-12-05T03:30:00.000Z');
    const rem = await Reminder.create({
      userId: user._id,
      title: 'Driver Salary',
      category: 'STAFF_SALARY',
      personName: 'Manoj',
      amount: 14000,
      dueDay: 5,
      reminderTime: '09:00',
      timezone: 'Asia/Kolkata',
      notificationChannel: 'EMAIL',
      status: 'ACTIVE',
      nextRunAt: dueAt,
    });

    let callCount = 0;
    const flakyProvider: NotificationProvider = {
      name: 'FlakyTestProvider',
      async send(_msg: NotificationMessage) {
        callCount += 1;
        if (callCount === 1) {
          return {
            success: false,
            isMock: true,
            providerName: 'FlakyTestProvider',
            providerMessageId: null,
            errorMessage: 'Transient upstream timeout',
          };
        }
        return {
          success: true,
          isMock: true,
          providerName: 'FlakyTestProvider',
          providerMessageId: `flaky-ok-${callCount}`,
          errorMessage: null,
        };
      },
    };
    setNotificationProvider(flakyProvider);

    await runSchedulerTick(new Date('2026-12-05T03:31:00Z'));
    const dispatch = await runOutboxDispatcherTick();
    expect(dispatch.dispatchedCount).toBe(1);

    // Override queue job backoff to fast 100ms for test or test worker with real BullMQ
    const queue = getNotificationQueue();
    const jobs = await queue.getJobs(['waiting', 'delayed', 'active']);
    expect(jobs).toHaveLength(1);

    const { worker, close } = createNotificationWorker();

    try {
      // Wait for BullMQ worker to complete retry (initial attempt fails -> 2s exponential backoff -> attempt 2 succeeds)
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Worker timeout waiting for retry completion')), 10000);
        worker.on('completed', () => {
          clearTimeout(timeout);
          resolve();
        });
      });

      expect(callCount).toBe(2);
      const delivery = await NotificationDelivery.findOne({
        reminderId: rem._id,
        occurrenceKey: '2026-12',
      });
      expect(delivery?.status).toBe('MOCK_DELIVERED');
      expect(delivery?.attempts).toBe(2);

      // Re-processing same job idempotently does NOT invoke provider again
      const outbox = await NotificationOutbox.findOne({ reminderId: rem._id });
      const secondRun = await processNotificationJob(
        {
          outboxId: outbox!._id.toString(),
          reminderId: rem._id.toString(),
          userId: user._id.toString(),
          occurrenceKey: '2026-12',
          notificationType: 'MONTHLY_DUE',
          channel: 'EMAIL',
        },
        0
      );
      expect(secondRun.action).toBe('SKIPPED_DUPLICATE');
      expect(callCount).toBe(2);
    } finally {
      await close();
    }
  });

  it('records FAILED delivery and dead-letters outbox when provider fails permanently', async () => {
    const user = await User.create({
      name: 'Fail User',
      email: 'fail@example.com',
      passwordHash: 'hash',
      timezone: 'Asia/Kolkata',
    });

    const rem = await Reminder.create({
      userId: user._id,
      title: 'Electricity Bill',
      category: 'ELECTRICITY',
      amount: null,
      dueDay: 15,
      reminderTime: '09:00',
      timezone: 'Asia/Kolkata',
      notificationChannel: 'PUSH',
      status: 'ACTIVE',
      nextRunAt: new Date('2026-12-15T03:30:00Z'),
    });

    const outbox = await NotificationOutbox.create({
      reminderId: rem._id,
      userId: user._id,
      occurrenceKey: '2026-12',
      notificationType: 'MONTHLY_DUE',
      channel: 'PUSH',
      payload: {
        title: rem.title,
        category: rem.category,
        personName: null,
        amount: null,
        currency: 'INR',
        dueDay: 15,
        reminderTime: '09:00',
        timezone: 'Asia/Kolkata',
        dueAtUtc: '2026-12-15T03:30:00.000Z',
      },
      status: 'DISPATCHED',
      attempts: 1,
    });

    setNotificationProvider({
      name: 'FailingProvider',
      async send() {
        return {
          success: false,
          isMock: true,
          providerName: 'FailingProvider',
          providerMessageId: null,
          errorMessage: 'Push gateway unreachable',
        };
      },
    });

    await expect(
      processNotificationJob(
        {
          outboxId: outbox._id.toString(),
          reminderId: rem._id.toString(),
          userId: user._id.toString(),
          occurrenceKey: '2026-12',
          notificationType: 'MONTHLY_DUE',
          channel: 'PUSH',
        },
        4
      )
    ).rejects.toThrow('Push gateway unreachable');

    await markOutboxDeadLettered(outbox._id.toString(), 'Push gateway unreachable');

    const delivery = await NotificationDelivery.findOne({ reminderId: rem._id });
    expect(delivery?.status).toBe('FAILED');
    expect(delivery?.errorMessage).toBe('Push gateway unreachable');
    expect(delivery?.attempts).toBe(5);

    const updatedOutbox = await NotificationOutbox.findById(outbox._id);
    expect(updatedOutbox?.status).toBe('FAILED');
    expect(updatedOutbox?.lastError).toBe('Push gateway unreachable');

    // Verify deleted reminder is skipped if job runs later
    await Reminder.updateOne({ _id: rem._id }, { $set: { deletedAt: new Date() } });
    const skipRes = await processNotificationJob(
      {
        outboxId: outbox._id.toString(),
        reminderId: new mongoose.Types.ObjectId(rem._id).toString(),
        userId: user._id.toString(),
        occurrenceKey: '2026-12',
        notificationType: 'MONTHLY_DUE',
        channel: 'PUSH',
      },
      0
    );
    expect(skipRes.action).toBe('SKIPPED_DELETED_OR_PAUSED');
  });

  it('recovers missed scheduler intervals and handles poison records without infinite loops', async () => {
    const user = await User.create({
      name: 'Recovery User',
      email: 'recovery@example.com',
      passwordHash: 'hash',
      timezone: 'Asia/Kolkata',
    });

    // Missed interval: due Dec 5 09:00 IST, scheduler wakes up Dec 7 12:00 IST
    const missedDue = new Date('2026-12-05T03:30:00.000Z');
    const validRem = await Reminder.create({
      userId: user._id,
      title: 'Cook Salary',
      category: 'STAFF_SALARY',
      amount: 4000,
      dueDay: 5,
      reminderTime: '09:00',
      timezone: 'Asia/Kolkata',
      status: 'ACTIVE',
      nextRunAt: missedDue,
    });

    // Poison record with invalid timezone inserted directly into DB
    const poisonRem = await Reminder.create({
      userId: user._id,
      title: 'Corrupted TZ Reminder',
      category: 'OTHER',
      amount: 100,
      dueDay: 5,
      reminderTime: '09:00',
      timezone: 'Invalid/CorruptedZone',
      status: 'ACTIVE',
      nextRunAt: missedDue,
    });

    const recoveryTime = new Date('2026-12-07T06:30:00.000Z');
    const summary = await runSchedulerTick(recoveryTime, 1);

    expect(summary.outboxCreatedCount).toBe(1);
    expect(summary.failedCount).toBe(1);

    const refreshedValid = await Reminder.findById(validRem._id);
    expect(refreshedValid?.nextRunAt.toISOString()).toBe('2027-01-05T03:30:00.000Z');
    expect(refreshedValid?.lockedUntil).toBeNull();

    // Poison reminder lock was cleanly released after failure without hanging in an infinite loop
    const refreshedPoison = await Reminder.findById(poisonRem._id);
    expect(refreshedPoison?.lockedUntil).toBeNull();
  });
});
