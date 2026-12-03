import mongoose, { Document, Schema } from 'mongoose';

export const REMINDER_CATEGORIES = [
  'STAFF_SALARY',
  'RENT',
  'ELECTRICITY',
  'UTILITY',
  'OTHER',
] as const;

export type ReminderCategory = (typeof REMINDER_CATEGORIES)[number];

export const REMINDER_FREQUENCIES = ['MONTHLY'] as const;
export type ReminderFrequency = (typeof REMINDER_FREQUENCIES)[number];

export const REMINDER_STATUSES = ['ACTIVE', 'PAUSED'] as const;
export type ReminderStatus = (typeof REMINDER_STATUSES)[number];

export const NOTIFICATION_CHANNELS = ['IN_APP', 'EMAIL', 'PUSH'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export interface IReminder extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  title: string;
  category: ReminderCategory;
  personName: string | null;
  description: string | null;
  amount: number | null;
  currency: string;
  dueDay: number;
  reminderTime: string;
  timezone: string;
  frequency: ReminderFrequency;
  notificationChannel: NotificationChannel;
  status: ReminderStatus;
  nextRunAt: Date;
  lockedUntil: Date | null;
  lockToken: string | null;
  scheduleVersion: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const reminderSchema = new Schema<IReminder>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 150,
    },
    category: {
      type: String,
      enum: REMINDER_CATEGORIES,
      required: true,
    },
    personName: {
      type: String,
      trim: true,
      maxlength: 100,
      default: null,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },
    amount: {
      type: Number,
      default: null,
      validate: {
        validator(val: number | null) {
          return val === null || (typeof val === 'number' && Number.isFinite(val) && val > 0);
        },
        message: 'Amount must be a positive number or null',
      },
    },
    currency: {
      type: String,
      required: true,
      default: 'INR',
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 3,
    },
    dueDay: {
      type: Number,
      required: true,
      min: 1,
      max: 31,
    },
    reminderTime: {
      type: String,
      required: true,
      default: '09:00',
    },
    timezone: {
      type: String,
      required: true,
      default: 'Asia/Kolkata',
      trim: true,
    },
    frequency: {
      type: String,
      enum: REMINDER_FREQUENCIES,
      required: true,
      default: 'MONTHLY',
    },
    notificationChannel: {
      type: String,
      enum: NOTIFICATION_CHANNELS,
      required: true,
      default: 'IN_APP',
    },
    status: {
      type: String,
      enum: REMINDER_STATUSES,
      required: true,
      default: 'ACTIVE',
    },
    nextRunAt: {
      type: Date,
      required: true,
    },
    lockedUntil: {
      type: Date,
      default: null,
    },
    lockToken: {
      type: String,
      default: null,
    },
    scheduleVersion: {
      type: Number,
      required: true,
      default: 1,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, unknown>) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Core scheduling index specified in requirements
reminderSchema.index({ status: 1, nextRunAt: 1 });
// Optimized scheduler poll index filtering out soft-deleted records and honoring leases
reminderSchema.index({ status: 1, deletedAt: 1, nextRunAt: 1, lockedUntil: 1 });
// User queries sorted by nextRunAt
reminderSchema.index({ userId: 1, nextRunAt: 1 });
// User queries sorted by upcoming due date excluding soft-deleted records
reminderSchema.index({ userId: 1, deletedAt: 1, nextRunAt: 1 });
// User filtered queries by category and status
reminderSchema.index({ userId: 1, deletedAt: 1, category: 1, status: 1 });

export const Reminder = mongoose.model<IReminder>('Reminder', reminderSchema);
