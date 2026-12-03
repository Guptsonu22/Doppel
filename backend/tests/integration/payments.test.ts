import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { clearTestDb, registerTestUser, setupTestDb, teardownTestDb } from '../helpers/testDb.js';

const app = createApp();

describe('Payments, Duplicate Prevention & Dashboard Summary Tests', () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  it('marks payment as paid, preserves recurring reminder, and prevents duplicate monthly payment', async () => {
    const { token } = await registerTestUser(app, { email: 'payer@example.com' });

    const cookRes = await request(app)
      .post('/api/reminders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Cook Salary',
        category: 'STAFF_SALARY',
        personName: 'Ramesh',
        amount: 4000,
        dueDay: 5,
      });
    const cookId = cookRes.body.data.reminder._id as string;

    // Mark current month paid
    const firstPay = await request(app)
      .patch(`/api/reminders/${cookId}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        occurrenceKey: '2026-12',
        amountPaid: 4000,
        notes: 'Paid in cash',
      });

    expect(firstPay.status).toBe(200);
    expect(firstPay.body.data.occurrence.status).toBe('PAID');
    expect(firstPay.body.data.occurrence.paidAt).toBeTruthy();
    expect(firstPay.body.data.reminder.status).toBe('ACTIVE');

    // Duplicate payment for same month must fail with 409 ALREADY_PAID
    const duplicatePay = await request(app)
      .patch(`/api/reminders/${cookId}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        occurrenceKey: '2026-12',
        amountPaid: 4000,
      });

    expect(duplicatePay.status).toBe(409);
    expect(duplicatePay.body.code).toBe('ALREADY_PAID');

    // Paying next billing month (2027-01) is allowed
    const nextMonthPay = await request(app)
      .patch(`/api/reminders/${cookId}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        occurrenceKey: '2027-01',
        amountPaid: 4000,
      });
    expect(nextMonthPay.status).toBe(200);

    // Variable amount bill requires explicit amountPaid
    const elecRes = await request(app)
      .post('/api/reminders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Electricity Bill',
        category: 'ELECTRICITY',
        amount: null,
        dueDay: 15,
      });
    const elecId = elecRes.body.data.reminder._id as string;

    const missingAmountPay = await request(app)
      .patch(`/api/reminders/${elecId}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({ occurrenceKey: '2026-12' });
    expect(missingAmountPay.status).toBe(400);
    expect(missingAmountPay.body.code).toBe('AMOUNT_REQUIRED');

    const validVarPay = await request(app)
      .patch(`/api/reminders/${elecId}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({ occurrenceKey: '2026-12', amountPaid: 2350 });
    expect(validVarPay.status).toBe(200);
    expect(validVarPay.body.data.occurrence.amountPaid).toBe(2350);

    // Dashboard summary sums ONLY fixed known amounts (4000) and counts variable bills separately
    const summaryRes = await request(app)
      .get('/api/dashboard/summary')
      .set('Authorization', `Bearer ${token}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.totals.totalMonthlyKnownAmount).toBe(4000);
    expect(summaryRes.body.data.totals.knownAmountCount).toBe(1);
    expect(summaryRes.body.data.totals.variableAmountCount).toBe(1);

    // Global payment history returns all recorded occurrences
    const historyRes = await request(app)
      .get('/api/payments/history')
      .set('Authorization', `Bearer ${token}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.records.length).toBe(3);
  });
});
