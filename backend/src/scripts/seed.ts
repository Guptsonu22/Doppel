import bcrypt from 'bcryptjs';
import { DateTime } from 'luxon';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { logger } from '../config/logger.js';
import { NotificationDelivery } from '../models/NotificationDelivery.js';
import { PaymentOccurrence } from '../models/PaymentOccurrence.js';
import { Reminder } from '../models/Reminder.js';
import { User } from '../models/User.js';
import { calculateNextRunDate, getDueDateForOccurrence } from '../utils/dateCalc.js';

const DEMO_EMAIL = 'demo@paypulse.local';
const DEMO_PASSWORD = 'DemoUser123!';

async function seed(): Promise<void> {
  await connectDatabase();

  let user = await User.findOne({ email: DEMO_EMAIL });
  if (!user) {
    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);
    user = await User.create({
      name: 'Aarav Sharma',
      email: DEMO_EMAIL,
      passwordHash,
      timezone: 'Asia/Kolkata',
    });
    logger.info('Created demo user', { email: DEMO_EMAIL });
  } else {
    logger.info('Demo user already exists', { email: DEMO_EMAIL });
  }

  const now = new Date();
  const zonedNow = DateTime.fromJSDate(now, { zone: 'utc' }).setZone('Asia/Kolkata');
  const currentMonthKey = zonedNow.toFormat('yyyy-MM');
  const previousMonthKey = zonedNow.minus({ months: 1 }).toFormat('yyyy-MM');
  const createdLastMonth = zonedNow.minus({ months: 1 }).startOf('month').toUTC().toJSDate();

  const existingCount = await Reminder.countDocuments({ userId: user._id, deletedAt: null });
  if (existingCount > 0) {
    logger.info('Demo reminders already exist; skipping seed insert', { existingCount });
    await disconnectDatabase();
    return;
  }

  const seedReminders = [
    {
      title: 'Cook Salary',
      category: 'STAFF_SALARY' as const,
      personName: 'Ramesh',
      description: 'Monthly morning & evening meal preparation',
      amount: 4000,
      currency: 'INR',
      dueDay: 5,
      reminderTime: '09:00',
      timezone: 'Asia/Kolkata',
      notificationChannel: 'IN_APP' as const,
      status: 'ACTIVE' as const,
    },
    {
      title: 'Cleaner Salary',
      category: 'STAFF_SALARY' as const,
      personName: 'Sunita',
      description: 'Daily housekeeping service',
      amount: 2500,
      currency: 'INR',
      dueDay: 2,
      reminderTime: '09:00',
      timezone: 'Asia/Kolkata',
      notificationChannel: 'IN_APP' as const,
      status: 'ACTIVE' as const,
    },
    {
      title: 'Driver Salary',
      category: 'STAFF_SALARY' as const,
      personName: 'Manoj',
      description: 'Monthly driver salary',
      amount: 14000,
      currency: 'INR',
      dueDay: 1,
      reminderTime: '09:00',
      timezone: 'Asia/Kolkata',
      notificationChannel: 'EMAIL' as const,
      status: 'ACTIVE' as const,
    },
    {
      title: 'Dog-walker Salary',
      category: 'STAFF_SALARY' as const,
      personName: 'Arjun',
      description: 'Evening dog walking service',
      amount: 3000,
      currency: 'INR',
      dueDay: 10,
      reminderTime: '09:00',
      timezone: 'Asia/Kolkata',
      notificationChannel: 'PUSH' as const,
      status: 'ACTIVE' as const,
    },
    {
      title: 'House Rent',
      category: 'RENT' as const,
      personName: 'Mr. Verma (Landlord)',
      description: '2BHK apartment monthly rent',
      amount: 24000,
      currency: 'INR',
      dueDay: 1,
      reminderTime: '09:00',
      timezone: 'Asia/Kolkata',
      notificationChannel: 'EMAIL' as const,
      status: 'ACTIVE' as const,
    },
    {
      title: 'Electricity Bill',
      category: 'ELECTRICITY' as const,
      personName: 'BESCOM',
      description: 'Monthly metered electricity bill (variable amount)',
      amount: null,
      currency: 'INR',
      dueDay: 15,
      reminderTime: '10:00',
      timezone: 'Asia/Kolkata',
      notificationChannel: 'IN_APP' as const,
      status: 'ACTIVE' as const,
    },
  ];

  const createdReminders = [];
  for (const item of seedReminders) {
    const nextRunAt = calculateNextRunDate(item, now);
    const created = await Reminder.create({
      userId: user._id,
      ...item,
      frequency: 'MONTHLY',
      nextRunAt,
      createdAt: createdLastMonth,
    });
    createdReminders.push(created);
  }

  // Record previous month as PAID for fixed bills and variable electricity bill
  for (const rem of createdReminders) {
    const prevDueDate = getDueDateForOccurrence(rem, previousMonthKey);
    const paidAmount = rem.amount ?? 1850;
    await PaymentOccurrence.create({
      userId: user._id,
      reminderId: rem._id,
      occurrenceKey: previousMonthKey,
      dueDate: prevDueDate,
      amountDue: rem.amount,
      amountPaid: paidAmount,
      currency: rem.currency,
      status: 'PAID',
      paidAt: prevDueDate,
      notes: 'Paid on schedule',
    });
  }

  // Mark House Rent as PAID for the current month and Driver Salary as an overdue occurrence
  // so Paid, Pending, and Overdue filters all show meaningful live records.
  const houseRent = createdReminders.find((r) => r.title === 'House Rent');
  if (houseRent) {
    const currDue = getDueDateForOccurrence(houseRent, currentMonthKey);
    await PaymentOccurrence.create({
      userId: user._id,
      reminderId: houseRent._id,
      occurrenceKey: currentMonthKey,
      dueDate: currDue,
      amountDue: houseRent.amount,
      amountPaid: houseRent.amount,
      currency: houseRent.currency,
      status: 'PAID',
      paidAt: now,
      notes: 'Transferred via UPI',
    });

    await NotificationDelivery.create({
      userId: user._id,
      reminderId: houseRent._id,
      occurrenceKey: currentMonthKey,
      notificationType: 'MONTHLY_DUE',
      channel: houseRent.notificationChannel,
      status: 'MOCK_DELIVERED',
      providerName: 'MockNotificationProvider',
      providerMessageId: `mock-seed-${houseRent._id.toString()}`,
      sentAt: currDue,
      attempts: 1,
    });
  }

  const driverSalary = createdReminders.find((r) => r.title === 'Driver Salary');
  if (driverSalary) {
    const driverDue = getDueDateForOccurrence(driverSalary, currentMonthKey);
    if (driverDue.getTime() < now.getTime()) {
      await PaymentOccurrence.create({
        userId: user._id,
        reminderId: driverSalary._id,
        occurrenceKey: currentMonthKey,
        dueDate: driverDue,
        amountDue: driverSalary.amount,
        amountPaid: null,
        currency: driverSalary.currency,
        status: 'PENDING',
        paidAt: null,
        notes: null,
      });
    }
  }

  logger.info('Seed completed successfully', {
    demoEmail: DEMO_EMAIL,
    remindersCreated: createdReminders.length,
  });

  await disconnectDatabase();
}

seed().catch((err) => {
  logger.error('Seed script failed', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
