import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { PaymentOccurrence } from '../../src/models/PaymentOccurrence.js';
import { clearTestDb, registerTestUser, setupTestDb, teardownTestDb } from '../helpers/testDb.js';

const app = createApp();

describe('Reminder CRUD & Ownership Integration Tests', () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  it('creates fixed & variable reminders, lists, searches, paginates, updates, and soft-deletes', async () => {
    const { token } = await registerTestUser(app, { email: 'alice@example.com' });

    // Create Cook Salary
    const createCook = await request(app)
      .post('/api/reminders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Cook Salary',
        category: 'STAFF_SALARY',
        personName: 'Ramesh',
        amount: 4000,
        currency: 'INR',
        dueDay: 5,
        reminderTime: '09:00',
        timezone: 'Asia/Kolkata',
        frequency: 'MONTHLY',
      });

    expect(createCook.status).toBe(201);
    expect(createCook.body.success).toBe(true);
    expect(createCook.body.data.reminder.nextRunAt).toBeTruthy();

    // Create Electricity with variable amount
    const createElec = await request(app)
      .post('/api/reminders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Electricity Bill',
        category: 'ELECTRICITY',
        personName: 'BESCOM',
        amount: null,
        dueDay: 18,
      });

    expect(createElec.status).toBe(201);
    expect(createElec.body.data.reminder.amount).toBeNull();

    // List and filter by search
    const searchRes = await request(app)
      .get('/api/reminders?search=Cook&page=1&limit=10')
      .set('Authorization', `Bearer ${token}`);

    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.reminders).toHaveLength(1);
    expect(searchRes.body.data.reminders[0].title).toBe('Cook Salary');

    // Update reminder schedule -> recalculates nextRunAt and preserves historical occurrences
    const cookId = createCook.body.data.reminder._id as string;
    const oldNextRunAt = createCook.body.data.reminder.nextRunAt;

    await PaymentOccurrence.create({
      userId: createCook.body.data.reminder.userId,
      reminderId: cookId,
      occurrenceKey: '2026-10',
      dueDate: new Date('2026-10-05T03:30:00Z'),
      amountDue: 4000,
      amountPaid: 4000,
      currency: 'INR',
      status: 'PAID',
      paidAt: new Date('2026-10-05T04:00:00Z'),
    });

    const updateRes = await request(app)
      .put(`/api/reminders/${cookId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        dueDay: 22,
        reminderTime: '11:30',
        amount: 4500,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.reminder.amount).toBe(4500);
    expect(updateRes.body.data.reminder.nextRunAt).not.toBe(oldNextRunAt);

    // History preserved after update
    const histAfterUpdate = await request(app)
      .get(`/api/reminders/${cookId}/history`)
      .set('Authorization', `Bearer ${token}`);
    expect(histAfterUpdate.status).toBe(200);
    expect(histAfterUpdate.body.data.history).toHaveLength(1);
    expect(histAfterUpdate.body.data.history[0].amountPaid).toBe(4000);

    // Soft delete reminder -> excluded from active list, history still accessible
    const delRes = await request(app)
      .delete(`/api/reminders/${cookId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(delRes.status).toBe(200);

    const afterDeleteGet = await request(app)
      .get(`/api/reminders/${cookId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(afterDeleteGet.status).toBe(404);

    const histAfterDelete = await request(app)
      .get(`/api/reminders/${cookId}/history`)
      .set('Authorization', `Bearer ${token}`);
    expect(histAfterDelete.status).toBe(200);
    expect(histAfterDelete.body.data.history).toHaveLength(1);
  });

  it('prevents accessing, updating, paying, or deleting another user reminders', async () => {
    const userA = await registerTestUser(app, { email: 'owner@example.com' });
    const userB = await registerTestUser(app, { email: 'intruder@example.com' });

    const created = await request(app)
      .post('/api/reminders')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({
        title: 'House Rent',
        category: 'RENT',
        amount: 24000,
        dueDay: 5,
      });

    const reminderId = created.body.data.reminder._id as string;

    const getRes = await request(app)
      .get(`/api/reminders/${reminderId}`)
      .set('Authorization', `Bearer ${userB.token}`);
    expect(getRes.status).toBe(403);

    const putRes = await request(app)
      .put(`/api/reminders/${reminderId}`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ amount: 1 });
    expect(putRes.status).toBe(403);

    const payRes = await request(app)
      .patch(`/api/reminders/${reminderId}/pay`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({});
    expect(payRes.status).toBe(403);

    const delRes = await request(app)
      .delete(`/api/reminders/${reminderId}`)
      .set('Authorization', `Bearer ${userB.token}`);
    expect(delRes.status).toBe(403);

    // Invalid ObjectId validation
    const invalidRes = await request(app)
      .get('/api/reminders/not-a-valid-object-id')
      .set('Authorization', `Bearer ${userA.token}`);
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.code).toBe('INVALID_OBJECT_ID');

    // Invalid dueDay returns structured error code
    const badDueDayRes = await request(app)
      .post('/api/reminders')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({
        title: 'Invalid Day',
        category: 'RENT',
        dueDay: 99,
      });
    expect(badDueDayRes.status).toBe(400);
    expect(badDueDayRes.body.code).toBe('INVALID_DUE_DAY');
  });
});
