import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { closeHealthRedis } from '../../src/routes/health.routes.js';
import { clearTestDb, setupTestDb, teardownTestDb } from '../helpers/testDb.js';

const app = createApp();

describe('Authentication, Profile & Health API Tests', () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await closeHealthRedis();
    await teardownTestDb();
  });

  it('registers, prevents duplicate email, logs in, fetches/updates profile, and reports health', async () => {
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.data.dependencies.mongodb).toBe('up');
    expect(healthRes.body.data.dependencies.redis).toBe('up');

    const regRes = await request(app).post('/api/auth/register').send({
      name: 'Riya Kapoor',
      email: 'riya@example.com',
      password: 'Password123!',
      timezone: 'Asia/Kolkata',
    });

    expect(regRes.status).toBe(201);
    expect(regRes.body.data.token).toBeTruthy();
    expect(regRes.body.data.user.passwordHash).toBeUndefined();

    // Duplicate email rejected
    const dupRes = await request(app).post('/api/auth/register').send({
      name: 'Riya Again',
      email: 'riya@example.com',
      password: 'Password123!',
    });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe('EMAIL_ALREADY_EXISTS');

    // Wrong password rejected
    const badLogin = await request(app).post('/api/auth/login').send({
      email: 'riya@example.com',
      password: 'WrongPassword!',
    });
    expect(badLogin.status).toBe(401);
    expect(badLogin.body.code).toBe('INVALID_CREDENTIALS');

    // Valid login + GET /me + PATCH /me
    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'riya@example.com',
      password: 'Password123!',
    });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.data.token as string;

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe('riya@example.com');

    const patchMe = await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ timezone: 'America/New_York' });
    expect(patchMe.status).toBe(200);
    expect(patchMe.body.data.user.timezone).toBe('America/New_York');
  });
});
