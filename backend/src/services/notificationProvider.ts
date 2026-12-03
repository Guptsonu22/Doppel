import { logger } from '../config/logger.js';
import type { NotificationChannel } from '../models/Reminder.js';

export interface NotificationMessage {
  reminderId: string;
  userId: string;
  occurrenceKey: string;
  channel: NotificationChannel;
  title: string;
  category: string;
  personName: string | null;
  amount: number | null;
  currency: string;
  dueAtUtc: string;
  timezone: string;
}

export interface NotificationDeliveryResult {
  success: boolean;
  isMock: boolean;
  providerName: string;
  providerMessageId: string | null;
  errorMessage: string | null;
}

/**
 * Extensible provider contract for sending reminder notifications.
 * Future production adapters:
 * - FCMNotificationProvider (Firebase Cloud Messaging for PUSH)
 * - ResendEmailProvider / SendGridEmailProvider (for EMAIL)
 * - TwilioSmsProvider (for SMS)
 */
export interface NotificationProvider {
  readonly name: string;
  send(message: NotificationMessage): Promise<NotificationDeliveryResult>;
}

export class MockNotificationProvider implements NotificationProvider {
  public readonly name = 'MockNotificationProvider';

  async send(message: NotificationMessage): Promise<NotificationDeliveryResult> {
    const amountLabel =
      message.amount !== null ? `${message.currency} ${message.amount}` : 'Variable amount';
    const payeeLabel = message.personName ? ` (${message.personName})` : '';

    logger.info('[MOCK NOTIFICATION] Processed reminder notification', {
      provider: this.name,
      channel: message.channel,
      reminderId: message.reminderId,
      userId: message.userId,
      occurrenceKey: message.occurrenceKey,
      title: message.title,
      summary: `${message.title}${payeeLabel} - ${amountLabel} due for ${message.occurrenceKey}`,
    });

    return {
      success: true,
      isMock: true,
      providerName: this.name,
      providerMessageId: `mock-${message.reminderId}-${message.occurrenceKey}-${Date.now()}`,
      errorMessage: null,
    };
  }
}

let activeProvider: NotificationProvider = new MockNotificationProvider();

export function getNotificationProvider(): NotificationProvider {
  return activeProvider;
}

export function setNotificationProvider(provider: NotificationProvider): void {
  activeProvider = provider;
}
