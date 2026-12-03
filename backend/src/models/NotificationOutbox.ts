import mongoose, { Document, Schema } from 'mongoose';
import { NOTIFICATION_CHANNELS, NotificationChannel } from './Reminder.js';

export const OUTBOX_STATUSES = [
  'STAGING',
  'PENDING',
  'PROCESSING',
  'DISPATCHED',
  'SKIPPED',
  'FAILED',
] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

export const NOTIFICATION_TYPES = ['MONTHLY_DUE'] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface OutboxPayload {
  title: string;
  category: string;
  personName: string | null;
  amount: number | null;
  currency: string;
  dueDay: number;
  reminderTime: string;
  timezone: string;
  dueAtUtc: string;
}

export interface INotificationOutbox extends Document {
  _id: mongoose.Types.ObjectId;
  reminderId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  occurrenceKey: string;
  notificationType: NotificationType;
  channel: NotificationChannel;
  payload: OutboxPayload;
  scheduleVersion: number;
  stagingLockToken: string | null;
  status: OutboxStatus;
  attempts: number;
  lockedAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const notificationOutboxSchema = new Schema<INotificationOutbox>(
  {
    reminderId: {
      type: Schema.Types.ObjectId,
      ref: 'Reminder',
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    occurrenceKey: {
      type: String,
      required: true,
      match: /^\d{4}-(0[1-9]|1[0-2])$/,
    },
    notificationType: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: true,
      default: 'MONTHLY_DUE',
    },
    channel: {
      type: String,
      enum: NOTIFICATION_CHANNELS,
      required: true,
      default: 'IN_APP',
    },
    payload: {
      type: Schema.Types.Mixed,
      required: true,
    },
    scheduleVersion: {
      type: Number,
      required: true,
      default: 1,
    },
    stagingLockToken: {
      type: String,
      default: null,
    },
    status: {
      type: String,
      enum: OUTBOX_STATUSES,
      required: true,
      default: 'PENDING',
    },
    attempts: {
      type: Number,
      required: true,
      default: 0,
    },
    lockedAt: {
      type: Date,
      default: null,
    },
    lastError: {
      type: String,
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

// Unique idempotency key per reminder occurrence and notification type
notificationOutboxSchema.index(
  { reminderId: 1, occurrenceKey: 1, notificationType: 1 },
  { unique: true }
);
// Dispatcher poll index
notificationOutboxSchema.index({ status: 1, createdAt: 1 });

export const NotificationOutbox = mongoose.model<INotificationOutbox>(
  'NotificationOutbox',
  notificationOutboxSchema
);
