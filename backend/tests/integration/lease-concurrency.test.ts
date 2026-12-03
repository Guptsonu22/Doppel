import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NotificationOutbox } from '../../src/models/NotificationOutbox.js';
import { PaymentOccurrence } from '../../src/models/PaymentOccurrence.js';
import { Reminder } from '../../src/models/Reminder.js';
import { User } from '../../src/models/User.js';
import { runOutboxDispatcherTick } from '../../src/scheduler/dispatcher.js';
import { runSchedulerTick } from '../../src/scheduler/scheduler.js';
import {
  softDeleteReminder,
  updateReminder,
  updateReminderStatus,
} from '../../src/services/reminder.service.js';
import { clearTestDb, setupTestDb, teardownTestDb } from '../helpers/testDb.js';

describe('Scheduler Lease Concurrency, ScheduleVersion & Outbox Safety Tests', () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  it('aborts cleanly when user edits schedule after lease claim without overwriting user edit or clearing lease prematurely', async () => {
    const user = await User.create({
      name: 'Edit Race User',
      email: 'edit-race@example.com',
      passwordHash: 'hash',
      timezone: 'Asia/Kolkata',
    });

    const originalDue = new Date('2026-12-05T03:30:00.000Z'); // Dec 5 09:00 IST
    const rem = await Reminder.create({
      userId: user._id,
      title: 'Cook Salary',
      category: 'STAFF_SALARY',
      amount: 4000,
      currency: 'INR',
      dueDay: 5,
      reminderTime: '09:00',
      timezone: 'Asia/Kolkata',
      status: 'ACTIVE',
      nextRunAt: originalDue,
      scheduleVersion: 1,
    });

    const evalNow = new Date('2026-12-05T03:30:05.000Z');
    let observedLeaseDuringUserUpdate: Date | null = null;
    let observedLockTokenDuringUserUpdate: string | null = null;

    const tickResult = await runSchedulerTick(evalNow, 100, {
      afterLeaseClaimed: async (reminderId) => {
        const beforeUserEdit = await Reminder.findById(reminderId).lean();
        observedLeaseDuringUserUpdate = beforeUserEdit?.lockedUntil ?? null;
        observedLockTokenDuringUserUpdate = beforeUserEdit?.lockToken ?? null;

        // Concurrent user edit changes dueDay from 5 to 25 while scheduler holds the lease
        await updateReminder(user._id.toString(), reminderId, {
          dueDay: 25,
          amount: 4500,
        });

        // Verify user update did NOT clear the active lease held by scheduler
        const rightAfterUserEdit = await Reminder.findById(reminderId).lean();
        expect(rightAfterUserEdit?.lockedUntil?.toISOString()).toBe(
          observedLeaseDuringUserUpdate?.toISOString()
        );
        expect(rightAfterUserEdit?.lockToken).toBe(observedLockTokenDuringUserUpdate);
        expect(rightAfterUserEdit?.scheduleVersion).toBe(2);
      },
    });

    expect(tickResult.claimedCount).toBe(1);
    expect(tickResult.abortedRaceCount).toBe(1);
    expect(tickResult.outboxCreatedCount).toBe(0);

    // Zero outbox or occurrence rows created for the stale Dec 5 schedule
    expect(await NotificationOutbox.countDocuments({ reminderId: rem._id })).toBe(0);
    expect(await PaymentOccurrence.countDocuments({ reminderId: rem._id })).toBe(0);

    // User's new dueDay=25, amount=4500, and recalculated nextRunAt are preserved, and lease is released
    const finalRem = await Reminder.findById(rem._id).lean();
    expect(finalRem?.dueDay).toBe(25);
    expect(finalRem?.amount).toBe(4500);
    expect(finalRem?.scheduleVersion).toBe(2);
    expect(finalRem?.lockedUntil).toBeNull();
    expect(finalRem?.lockToken).toBeNull();
    expect(finalRem?.nextRunAt.toISOString()).toBe('2026-12-25T03:30:00.000Z');

    // When Dec 25 arrives, scheduler fires properly for the updated schedule
    const dec25Tick = await runSchedulerTick(new Date('2026-12-25T03:31:00.000Z'));
    expect(dec25Tick.outboxCreatedCount).toBe(1);
    const outbox = await NotificationOutbox.findOne({ reminderId: rem._id }).lean();
    expect(outbox?.status).toBe('PENDING');
    expect(outbox?.payload.amount).toBe(4500);
    expect(outbox?.payload.dueDay).toBe(25);
  });

  it('rolls back STAGING outbox and aborts if user edits or pauses AFTER staging creation before fenced commit', async () => {
    const user = await User.create({
      name: 'Staging Race User',
      email: 'staging-race@example.com',
      passwordHash: 'hash',
      timezone: 'Asia/Kolkata',
    });

    const originalDue = new Date('2026-12-05T03:30:00.000Z');
    const rem = await Reminder.create({
      userId: user._id,
      title: 'Cleaner Salary',
      category: 'STAFF_SALARY',
      amount: 2500,
      currency: 'INR',
      dueDay: 5,
      reminderTime: '09:00',
      timezone: 'Asia/Kolkata',
      status: 'ACTIVE',
      nextRunAt: originalDue,
      scheduleVersion: 1,
    });

    const tickResult = await runSchedulerTick(new Date('2026-12-05T03:31:00.000Z'), 100, {
      afterStagingCreated: async (reminderId) => {
        // User pauses the reminder right before the scheduler's fenced updateOne commit
        await updateReminderStatus(user._id.toString(), reminderId, 'PAUSED');
      },
    });

    expect(tickResult.claimedCount).toBe(1);
    expect(tickResult.abortedRaceCount).toBe(1);
    expect(tickResult.outboxCreatedCount).toBe(0);

    // Uncommitted STAGING outbox and PENDING occurrence were rolled back cleanly
    expect(await NotificationOutbox.countDocuments({ reminderId: rem._id })).toBe(0);
    expect(await PaymentOccurrence.countDocuments({ reminderId: rem._id })).toBe(0);

    const pausedRem = await Reminder.findById(rem._id).lean();
    expect(pausedRem?.status).toBe('PAUSED');
    expect(pausedRem?.nextRunAt.toISOString()).toBe(originalDue.toISOString());
    expect(pausedRem?.lockedUntil).toBeNull();
    expect(pausedRem?.lockToken).toBeNull();

    // Resuming later recalculates nextRunAt cleanly for future month
    const resumed = await updateReminderStatus(user._id.toString(), rem._id.toString(), 'ACTIVE');
    expect(resumed.status).toBe('ACTIVE');
    expect(new Date(resumed.nextRunAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('aborts and emits no notification if user soft-deletes reminder mid-lease', async () => {
    const user = await User.create({
      name: 'Delete Race User',
      email: 'delete-race@example.com',
      passwordHash: 'hash',
      timezone: 'Asia/Kolkata',
    });

    const rem = await Reminder.create({
      userId: user._id,
      title: 'Dog-walker Salary',
      category: 'STAFF_SALARY',
      amount: 3000,
      dueDay: 5,
      reminderTime: '09:00',
      timezone: 'Asia/Kolkata',
      status: 'ACTIVE',
      nextRunAt: new Date('2026-12-05T03:30:00.000Z'),
    });

    const tickResult = await runSchedulerTick(new Date('2026-12-05T03:31:00.000Z'), 100, {
      afterStagingCreated: async (reminderId) => {
        await softDeleteReminder(user._id.toString(), reminderId);
      },
    });

    expect(tickResult.abortedRaceCount).toBe(1);
    expect(tickResult.outboxCreatedCount).toBe(0);
    expect(await NotificationOutbox.countDocuments({ reminderId: rem._id })).toBe(0);

    const deletedRem = await Reminder.findById(rem._id).lean();
    expect(deletedRem?.deletedAt).not.toBeNull();
    expect(deletedRem?.lockedUntil).toBeNull();
  });

  it('prevents stalled scheduler from clobbering successor scheduler lease, outbox, or occurrence', async () => {
    const user = await User.create({
      name: 'Stale Worker User',
      email: 'stale-worker@example.com',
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

    // Scheduler 1 stalls after creating STAGING outbox; its lease expires and Scheduler 2 takes over cleanly.
    const evalTime1 = new Date('2026-12-05T03:31:00.000Z');
    const evalTime2 = new Date(evalTime1.getTime() + 35_000); // > 30s lease expiry

    const sched1Result = await runSchedulerTick(evalTime1, 100, {
      afterStagingCreated: async () => {
        // While Scheduler 1 is stalled past lease expiry, Scheduler 2 runs and completes the occurrence!
        const sched2Result = await runSchedulerTick(evalTime2, 100);
        expect(sched2Result.claimedCount).toBe(1);
        expect(sched2Result.outboxCreatedCount).toBe(1);
      },
    });

    // Scheduler 1 wakes up, sees lockToken/nextRunAt mismatch, aborts without deleting Scheduler 2's rows!
    expect(sched1Result.abortedRaceCount).toBe(1);

    const outboxes = await NotificationOutbox.find({ reminderId: rem._id }).lean();
    expect(outboxes).toHaveLength(1);
    expect(outboxes[0].status).toBe('PENDING');
    expect(outboxes[0].stagingLockToken).toBeNull();

    const occurrences = await PaymentOccurrence.find({ reminderId: rem._id }).lean();
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0].status).toBe('PENDING');

    const finalRem = await Reminder.findById(rem._id).lean();
    expect(finalRem?.nextRunAt.toISOString()).toBe('2027-01-05T03:30:00.000Z');
    expect(finalRem?.lockedUntil).toBeNull();
  });

  it('enforces unique occurrence and outbox database indexes and recovers orphaned STAGING rows in dispatcher', async () => {
    const user = await User.create({
      name: 'Index & Recovery User',
      email: 'index-recovery@example.com',
      passwordHash: 'hash',
      timezone: 'Asia/Kolkata',
    });

    const dueAt = new Date('2026-12-05T03:30:00.000Z');
    const rem = await Reminder.create({
      userId: user._id,
      title: 'Driver Salary',
      category: 'STAFF_SALARY',
      amount: 14000,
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
      amountDue: 14000,
      status: 'PENDING',
    });

    // Duplicate PaymentOccurrence rejected by unique compound index { reminderId, occurrenceKey }
    await expect(
      PaymentOccurrence.create({
        userId: user._id,
        reminderId: rem._id,
        occurrenceKey: '2026-12',
        dueDate: dueAt,
        amountDue: 14000,
        status: 'PENDING',
      })
    ).rejects.toThrow();

    // Simulate a scheduler crash AFTER advancing Reminder.nextRunAt to Jan 5, leaving STAGING outbox > 35s old
    const orphanCreatedAt = new Date(Date.now() - 40_000);
    await Reminder.updateOne(
      { _id: rem._id },
      { $set: { nextRunAt: new Date('2027-01-05T03:30:00.000Z'), lockedUntil: null, lockToken: null } }
    );

    const orphan = await NotificationOutbox.create({
      reminderId: rem._id,
      userId: user._id,
      occurrenceKey: '2026-12',
      notificationType: 'MONTHLY_DUE',
      channel: 'IN_APP',
      payload: {
        title: rem.title,
        category: rem.category,
        personName: null,
        amount: 14000,
        currency: 'INR',
        dueDay: 5,
        reminderTime: '09:00',
        timezone: 'Asia/Kolkata',
        dueAtUtc: dueAt.toISOString(),
      },
      scheduleVersion: 1,
      stagingLockToken: 'crashed-token',
      status: 'STAGING',
      attempts: 0,
    });

    // Backdate updatedAt in MongoDB directly so dispatcher treats it as stale > 35s
    await NotificationOutbox.collection.updateOne(
      { _id: orphan._id },
      { $set: { updatedAt: orphanCreatedAt } }
    );

    // Duplicate NotificationOutbox rejected by unique compound index { reminderId, occurrenceKey, notificationType }
    await expect(
      NotificationOutbox.create({
        reminderId: rem._id,
        userId: user._id,
        occurrenceKey: '2026-12',
        notificationType: 'MONTHLY_DUE',
        channel: 'IN_APP',
        payload: orphan.payload,
        status: 'PENDING',
      })
    ).rejects.toThrow();

    const dispatchRes = await runOutboxDispatcherTick(100, new Date());
    expect(dispatchRes.recoveredStagingCount).toBe(1);
    expect(dispatchRes.dispatchedCount).toBe(1);

    const recoveredOutbox = await NotificationOutbox.findById(orphan._id).lean();
    expect(recoveredOutbox?.status).toBe('DISPATCHED');
  });
});
