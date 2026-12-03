import { describe, expect, it } from 'vitest';
import { createReminderSchema } from '../../src/validators/reminder.validator.js';

describe('Reminder Input Validation', () => {
  it('accepts valid fixed and variable-amount reminder payloads', () => {
    const cook = createReminderSchema.safeParse({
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
    expect(cook.success).toBe(true);

    const electricity = createReminderSchema.safeParse({
      title: 'Electricity Bill',
      category: 'ELECTRICITY',
      amount: null,
      dueDay: 15,
    });
    expect(electricity.success).toBe(true);
    if (electricity.success) {
      expect(electricity.data.amount).toBeNull();
      expect(electricity.data.currency).toBe('INR');
      expect(electricity.data.timezone).toBe('Asia/Kolkata');
    }
  });

  it('rejects invalid dueDay, negative amount, invalid time, and invalid timezone', () => {
    expect(
      createReminderSchema.safeParse({
        title: 'Bad Due Day',
        category: 'RENT',
        dueDay: 32,
      }).success
    ).toBe(false);

    expect(
      createReminderSchema.safeParse({
        title: 'Negative Amount',
        category: 'RENT',
        amount: -500,
        dueDay: 5,
      }).success
    ).toBe(false);

    expect(
      createReminderSchema.safeParse({
        title: 'Bad Time',
        category: 'RENT',
        dueDay: 5,
        reminderTime: '25:99',
      }).success
    ).toBe(false);

    expect(
      createReminderSchema.safeParse({
        title: 'Bad TZ',
        category: 'RENT',
        dueDay: 5,
        timezone: 'Invalid/Zone',
      }).success
    ).toBe(false);
  });
});
