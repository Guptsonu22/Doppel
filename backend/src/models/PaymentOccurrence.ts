import mongoose, { Document, Schema } from 'mongoose';

export const PAYMENT_STATUSES = ['PENDING', 'PAID', 'OVERDUE', 'SKIPPED'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface IPaymentOccurrence extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  reminderId: mongoose.Types.ObjectId;
  occurrenceKey: string;
  dueDate: Date;
  amountDue: number | null;
  amountPaid: number | null;
  currency: string;
  status: PaymentStatus;
  paidAt: Date | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const paymentOccurrenceSchema = new Schema<IPaymentOccurrence>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    reminderId: {
      type: Schema.Types.ObjectId,
      ref: 'Reminder',
      required: true,
    },
    occurrenceKey: {
      type: String,
      required: true,
      match: /^\d{4}-(0[1-9]|1[0-2])$/,
    },
    dueDate: {
      type: Date,
      required: true,
    },
    amountDue: {
      type: Number,
      default: null,
    },
    amountPaid: {
      type: Number,
      default: null,
    },
    currency: {
      type: String,
      required: true,
      default: 'INR',
      uppercase: true,
      trim: true,
    },
    status: {
      type: String,
      enum: PAYMENT_STATUSES,
      required: true,
      default: 'PENDING',
    },
    paidAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 300,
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

// Prevents duplicate payment records for the same reminder and billing month
paymentOccurrenceSchema.index({ reminderId: 1, occurrenceKey: 1 }, { unique: true });
// Supports user dashboard summary and monthly status queries
paymentOccurrenceSchema.index({ userId: 1, occurrenceKey: 1, status: 1 });
// Supports paginated global payment history sorted by newest due date
paymentOccurrenceSchema.index({ userId: 1, dueDate: -1 });

export const PaymentOccurrence = mongoose.model<IPaymentOccurrence>(
  'PaymentOccurrence',
  paymentOccurrenceSchema
);
