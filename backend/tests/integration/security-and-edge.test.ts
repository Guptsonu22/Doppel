import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { Reminder } from '../../src/models/Reminder.js';
import { clearTestDb, registerTestUser, setupTestDb, teardownTestDb } from '../helpers/testDb.js';

const app = createApp();

describe('Security, Validation, Edge Cases & Index Execution Plans', () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  it('rejects missing, malformed, expired, and non-ObjectId-subject JWTs with 401', async () => {
    const missing = await request(app).get('/api/reminders');
    expect(missing.status).toBe(401);
    expect(missing.body.code).toBe('UNAUTHORIZED');

    const malformed = await request(app)
      .get('/api/reminders')
      .set('Authorization', 'Bearer not.a.valid.jwt');
    expect(malformed.status).toBe(401);
    expect(malformed.body.code).toBe('INVALID_TOKEN');

    const expiredToken = jwt.sign(
      { sub: new mongoose.Types.ObjectId().toString(), email: 'a@b.com' },
      env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '-10s' }
    );
    const expiredRes = await request(app)
      .get('/api/reminders')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.code).toBe('INVALID_TOKEN');

    const nonObjectIdSubToken = jwt.sign(
      { sub: 'not-a-valid-hex-objectid', email: 'a@b.com' },
      env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '1h' }
    );
    const corruptedSubRes = await request(app)
      .get('/api/reminders')
      .set('Authorization', `Bearer ${nonObjectIdSubToken}`);
    expect(corruptedSubRes.status).toBe(401);
    expect(corruptedSubRes.body.code).toBe('INVALID_TOKEN');
  });

  it('handles malformed JSON, empty bodies, oversized payloads, NoSQL operator injection, and 12-char fake ObjectIds', async () => {
    const { token } = await registerTestUser(app, { email: 'sec@example.com' });

    // Malformed JSON
    const badJson = await request(app)
      .post('/api/reminders')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/json')
      .send('{"title": "broken"');
    expect(badJson.status).toBe(400);
    expect(badJson.body.code).toBe('INVALID_JSON');

    // Empty body
    const emptyBody = await request(app)
      .post('/api/reminders')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(emptyBody.status).toBe(400);

    // 12-character ASCII string bypass test (must NOT pass Mongoose ObjectId.isValid quirk)
    const twelveCharFakeId = await request(app)
      .get('/api/reminders/abcdefghijkl')
      .set('Authorization', `Bearer ${token}`);
    expect(twelveCharFakeId.status).toBe(400);
    expect(twelveCharFakeId.body.code).toBe('INVALID_OBJECT_ID');

    // MongoDB operator injection attempt
    const operatorInject = await request(app)
      .post('/api/reminders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: { $ne: '' },
        category: 'RENT',
        dueDay: 5,
      });
    expect(operatorInject.status).toBe(400);

    // Oversized JSON payload (>100kb)
    const hugeBody = {
      title: 'Oversized',
      category: 'RENT',
      dueDay: 5,
      description: 'x'.repeat(150 * 1024),
    };
    const oversized = await request(app)
      .post('/api/reminders')
      .set('Authorization', `Bearer ${token}`)
      .send(hugeBody);
    expect(oversized.status).toBe(413);

    // Security headers from Helmet
    const health = await request(app).get('/api/health');
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['x-frame-options']).toBe('SAMEORIGIN');
  });

  it('groups multi-currency dashboard totals separately instead of mixing currencies', async () => {
    const { token } = await registerTestUser(app, { email: 'multicurr@example.com' });

    await request(app)
      .post('/api/reminders')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Cook Salary', category: 'STAFF_SALARY', amount: 4000, currency: 'INR', dueDay: 5 });

    await request(app)
      .post('/api/reminders')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Cloud Bill', category: 'UTILITY', amount: 50, currency: 'USD', dueDay: 10 });

    const dash = await request(app)
      .get('/api/dashboard/summary')
      .set('Authorization', `Bearer ${token}`);

    expect(dash.status).toBe(200);
    expect(dash.body.data.totals.currencyTotals).toEqual(
      expect.arrayContaining([
        { currency: 'INR', total: 4000, count: 1 },
        { currency: 'USD', total: 50, count: 1 },
      ])
    );
  });

  it('executes scheduler and user queries via IXSCAN rather than COLLSCAN', async () => {
    const now = new Date();
    const schedExplain = await Reminder.find({
      status: 'ACTIVE',
      deletedAt: null,
      nextRunAt: { $lte: now },
      $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }],
    })
      .sort({ nextRunAt: 1 })
      .limit(100)
      .explain('executionStats');

    const schedPlan = JSON.stringify(schedExplain);
    expect(schedPlan).toContain('IXSCAN');
    expect(schedPlan).not.toContain('"stage":"COLLSCAN"');

    const userExplain = await Reminder.find({
      userId: new mongoose.Types.ObjectId(),
      deletedAt: null,
    })
      .sort({ nextRunAt: 1 })
      .limit(10)
      .explain('executionStats');

    const userPlan = JSON.stringify(userExplain);
    expect(userPlan).toContain('IXSCAN');
    expect(userPlan).not.toContain('"stage":"COLLSCAN"');
  });
});
