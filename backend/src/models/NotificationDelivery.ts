import mongoose, { Document, Schema } from 'mongoose';
import { NOTIFICATION_CHANNELS, NotificationChannel } from './Reminder.js';

export const DELIVERY_STATUSES = ['MOCK_DELIVERED', 'SENT', 'FAILED', 'SKIPPED'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export interface INotificationDelivery extends Document {
  _id: mongoose.Types.ObjectId;
  outboxId: mongoose.Types.ObjectId | null;
  reminderId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  occurrenceKey: string;
  notificationType: string;
  channel: NotificationChannel;
  status: DeliveryStatus;
  providerName: string;
  providerMessageId: string | null;
  errorMessage: string | null;
  sentAt: Date | null;
  attempts: number;
  createdAt: Date;
  updatedAt: Date;
}

const notificationDeliverySchema = new Schema<INotificationDelivery>(
  {
    outboxId: {
      type: Schema.Types.ObjectId,
      ref: 'NotificationOutbox',
      default: null,
    },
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
      required: true,
      default: 'MONTHLY_DUE',
    },
    channel: {
      type: String,
      enum: NOTIFICATION_CHANNELS,
      required: true,
    },
    status: {
      type: String,
      enum: DELIVERY_STATUSES,
      required: true,
    },
    providerName: {
      type: String,
      required: true,
      default: 'MockNotificationProvider',
    },
    providerMessageId: {
      type: String,
      default: null,
    },
    errorMessage: {
      type: String,
      default: null,
    },
    sentAt: {
      type: Date,
      default: null,
    },
    attempts: {
      type: Number,
      required: true,
      default: 1,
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

// Duplicate prevention per reminder occurrence and delivery channel
notificationDeliverySchema.index(
  { reminderId: 1, occurrenceKey: 1, channel: 1 },
  { unique: true }
);
// History lookup by user
notificationDeliverySchema.index({ userId: 1, createdAt: -1 });

export const NotificationDelivery = mongoose.model<INotificationDelivery>(
  'NotificationDelivery',
  notificationDeliverySchema
);
