import { DateTime, IANAZone } from 'luxon';
import { AppError } from './AppError.js';

export interface SchedulableReminderInput {
  dueDay: number;
  reminderTime: string;
  timezone: string;
  frequency?: string;
}

const TIME_24H_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const OCCURRENCE_KEY_REGEX = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isValidIanaTimezone(timezone: string): boolean {
  if (!timezone || typeof timezone !== 'string' || timezone.trim() !== timezone) {
    return false;
  }
  if (!IANAZone.isValidZone(timezone)) {
    return false;
  }
  return DateTime.now().setZone(timezone).isValid;
}

export function parseReminderTime(reminderTime: string): { hour: number; minute: number } {
  const match = TIME_24H_REGEX.exec(reminderTime);
  if (!match) {
    throw new AppError(
      'Reminder time must be in valid 24-hour HH:mm format',
      400,
      'INVALID_REMINDER_TIME'
    );
  }
  return {
    hour: Number(match[1]),
    minute: Number(match[2]),
  };
}

export function validateScheduleFields(reminder: SchedulableReminderInput): void {
  if (!Number.isInteger(reminder.dueDay) || reminder.dueDay < 1 || reminder.dueDay > 31) {
    throw new AppError('Due day must be between 1 and 31', 400, 'INVALID_DUE_DAY');
  }
  parseReminderTime(reminder.reminderTime);
  if (!isValidIanaTimezone(reminder.timezone)) {
    throw new AppError('Timezone must be a valid IANA timezone', 400, 'INVALID_TIMEZONE');
  }
  if (reminder.frequency && reminder.frequency !== 'MONTHLY') {
    throw new AppError('Only MONTHLY frequency is supported', 400, 'INVALID_FREQUENCY');
  }
}

/**
 * Builds a zoned DateTime for the target (year, month), clamping `dueDay`
 * to the actual number of days in that calendar month (e.g. 28/29 for Feb, 30 for Apr).
 */
export function buildZonedDueDateTime(
  year: number,
  month: number,
  dueDay: number,
  hour: number,
  minute: number,
  timezone: string
): DateTime {
  const monthAnchor = DateTime.fromObject({ year, month, day: 1 }, { zone: timezone });
  if (!monthAnchor.isValid || !monthAnchor.daysInMonth) {
    throw new AppError('Unable to compute zoned calendar date', 400, 'INVALID_DATE');
  }

  const targetDay = Math.min(dueDay, monthAnchor.daysInMonth);
  const dueDateTime = DateTime.fromObject(
    {
      year,
      month,
      day: targetDay,
      hour,
      minute,
      second: 0,
      millisecond: 0,
    },
    { zone: timezone }
  );

  if (!dueDateTime.isValid) {
    throw new AppError('Unable to compute zoned due datetime', 400, 'INVALID_DATE');
  }

  return dueDateTime;
}

/**
 * Calculates the next UTC Date when a monthly reminder should run,
 * respecting the reminder's IANA timezone, month lengths, and leap years.
 *
 * - If the current month's due timestamp is strictly after `referenceDate`,
 *   schedules within the current month.
 * - If the current month's due timestamp is at or before `referenceDate`,
 *   schedules in the following calendar month (re-clamping `dueDay` cleanly).
 */
export function calculateNextRunDate(
  reminder: SchedulableReminderInput,
  referenceDate: Date = new Date()
): Date {
  validateScheduleFields(reminder);

  const { hour, minute } = parseReminderTime(reminder.reminderTime);
  const refLocal = DateTime.fromJSDate(referenceDate, { zone: 'utc' }).setZone(reminder.timezone);

  if (!refLocal.isValid) {
    throw new AppError('Invalid reference date or timezone', 400, 'INVALID_TIMEZONE');
  }

  const thisMonthCandidate = buildZonedDueDateTime(
    refLocal.year,
    refLocal.month,
    reminder.dueDay,
    hour,
    minute,
    reminder.timezone
  );

  if (thisMonthCandidate.toMillis() > refLocal.toMillis()) {
    return thisMonthCandidate.toUTC().toJSDate();
  }

  // Advance to the next calendar month from the 1st of the current month so
  // clamped days (e.g. Feb 28) never drift away from original dueDay=31 in March.
  const nextMonthAnchor = refLocal.startOf('month').plus({ months: 1 });
  const nextMonthCandidate = buildZonedDueDateTime(
    nextMonthAnchor.year,
    nextMonthAnchor.month,
    reminder.dueDay,
    hour,
    minute,
    reminder.timezone
  );

  return nextMonthCandidate.toUTC().toJSDate();
}

/**
 * Returns the billing month key (`YYYY-MM`) in the specified IANA timezone.
 */
export function getOccurrenceKey(dateUtc: Date, timezone: string): string {
  if (!isValidIanaTimezone(timezone)) {
    throw new AppError('Timezone must be a valid IANA timezone', 400, 'INVALID_TIMEZONE');
  }
  const zoned = DateTime.fromJSDate(dateUtc, { zone: 'utc' }).setZone(timezone);
  return zoned.toFormat('yyyy-MM');
}

/**
 * Calculates the exact UTC due timestamp for a given reminder and `YYYY-MM` occurrenceKey.
 */
export function getDueDateForOccurrence(
  reminder: SchedulableReminderInput,
  occurrenceKey: string
): Date {
  validateScheduleFields(reminder);
  const match = OCCURRENCE_KEY_REGEX.exec(occurrenceKey);
  if (!match) {
    throw new AppError('Occurrence key must be in YYYY-MM format', 400, 'INVALID_OCCURRENCE_KEY');
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const { hour, minute } = parseReminderTime(reminder.reminderTime);

  return buildZonedDueDateTime(year, month, reminder.dueDay, hour, minute, reminder.timezone)
    .toUTC()
    .toJSDate();
}
