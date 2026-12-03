import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/db.js';
import { NotificationDelivery } from '../../src/models/NotificationDelivery.js';
import { NotificationOutbox } from '../../src/models/NotificationOutbox.js';
import { PaymentOccurrence } from '../../src/models/PaymentOccurrence.js';
import { Reminder } from '../../src/models/Reminder.js';
import { User } from '../../src/models/User.js';

export async function setupTestDb(): Promise<void> {
  await connectDatabase('mongodb://127.0.0.1:27017/doppel_reminders_test');
  await Promise.all([
    User.syncIndexes(),
    Reminder.syncIndexes(),
    PaymentOccurrence.syncIndexes(),
    NotificationOutbox.syncIndexes(),
    NotificationDelivery.syncIndexes(),
  ]);
}

export async function clearTestDb(): Promise<void> {
  await Promise.all([
    User.deleteMany({}),
    Reminder.deleteMany({}),
    PaymentOccurrence.deleteMany({}),
    NotificationOutbox.deleteMany({}),
    NotificationDelivery.deleteMany({}),
  ]);
}

export async function teardownTestDb(): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
  }
  await disconnectDatabase();
}

export async function registerTestUser(
  app: ReturnType<typeof createApp>,
  overrides: Partial<{ name: string; email: string; password: string; timezone: string }> = {}
) {
  const payload = {
    name: overrides.name ?? 'Test User',
    email: overrides.email ?? `user-${Date.now()}-${Math.random()}@example.com`,
    password: overrides.password ?? 'StrongPass123!',
    timezone: overrides.timezone ?? 'Asia/Kolkata',
  };

  const res = await request(app).post('/api/auth/register').send(payload);
  return {
    token: res.body.data.token as string,
    user: res.body.data.user as { id: string; email: string; name: string; timezone: string },
  };
}
