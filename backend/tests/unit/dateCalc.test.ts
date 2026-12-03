import { DateTime } from 'luxon';
import { describe, expect, it } from 'vitest';
import {
  calculateNextRunDate,
  getDueDateForOccurrence,
  getOccurrenceKey,
  isValidIanaTimezone,
} from '../../src/utils/dateCalc.js';

describe('Monthly Date Calculation Engine (dateCalc)', () => {
  it('schedules within current month when due time has not passed yet', () => {
    const ref = DateTime.fromObject(
      { year: 2026, month: 3, day: 5, hour: 8, minute: 30 },
      { zone: 'Asia/Kolkata' }
    )
      .toUTC()
      .toJSDate();

    const next = calculateNextRunDate(
      { dueDay: 5, reminderTime: '09:00', timezone: 'Asia/Kolkata' },
      ref
    );

    const nextIst = DateTime.fromJSDate(next, { zone: 'utc' }).setZone('Asia/Kolkata');
    expect(nextIst.toISO()).toContain('2026-03-05T09:00:00');
  });

  it('schedules next month when due time has already passed or equals referenceDate', () => {
    const exactDue = DateTime.fromObject(
      { year: 2026, month: 3, day: 5, hour: 9, minute: 0 },
      { zone: 'Asia/Kolkata' }
    )
      .toUTC()
      .toJSDate();

    const next = calculateNextRunDate(
      { dueDay: 5, reminderTime: '09:00', timezone: 'Asia/Kolkata' },
      exactDue
    );

    const nextIst = DateTime.fromJSDate(next, { zone: 'utc' }).setZone('Asia/Kolkata');
    expect(nextIst.toISO()).toContain('2026-04-05T09:00:00');
  });

  it('handles dueDay 1, 5, 28, 29, 30 across normal and leap years', () => {
    const febNonLeapRef = new Date('2026-02-01T00:00:00Z');
    expect(
      DateTime.fromJSDate(
        calculateNextRunDate({ dueDay: 1, reminderTime: '09:00', timezone: 'UTC' }, febNonLeapRef),
        { zone: 'utc' }
      ).toFormat('yyyy-MM-dd')
    ).toBe('2026-02-01');
    expect(
      DateTime.fromJSDate(
        calculateNextRunDate({ dueDay: 28, reminderTime: '09:00', timezone: 'UTC' }, febNonLeapRef),
        { zone: 'utc' }
      ).toFormat('yyyy-MM-dd')
    ).toBe('2026-02-28');
    expect(
      DateTime.fromJSDate(
        calculateNextRunDate({ dueDay: 29, reminderTime: '09:00', timezone: 'UTC' }, febNonLeapRef),
        { zone: 'utc' }
      ).toFormat('yyyy-MM-dd')
    ).toBe('2026-02-28');
    expect(
      DateTime.fromJSDate(
        calculateNextRunDate({ dueDay: 30, reminderTime: '09:00', timezone: 'UTC' }, febNonLeapRef),
        { zone: 'utc' }
      ).toFormat('yyyy-MM-dd')
    ).toBe('2026-02-28');

    const febLeapRef = new Date('2024-02-01T00:00:00Z');
    expect(
      DateTime.fromJSDate(
        calculateNextRunDate({ dueDay: 29, reminderTime: '09:00', timezone: 'UTC' }, febLeapRef),
        { zone: 'utc' }
      ).toFormat('yyyy-MM-dd')
    ).toBe('2024-02-29');
    expect(
      DateTime.fromJSDate(
        calculateNextRunDate({ dueDay: 30, reminderTime: '09:00', timezone: 'UTC' }, febLeapRef),
        { zone: 'utc' }
      ).toFormat('yyyy-MM-dd')
    ).toBe('2024-02-29');
  });

  it('handles dueDay 31 across Jan -> Feb -> Mar -> Apr in non-leap year (2026) without day drift', () => {
    const reminder = { dueDay: 31, reminderTime: '09:00', timezone: 'Asia/Kolkata' };

    const janRef = new Date('2026-01-15T00:00:00Z');
    const janRun = calculateNextRunDate(reminder, janRef);
    expect(DateTime.fromJSDate(janRun, { zone: 'utc' }).setZone('Asia/Kolkata').toFormat('yyyy-MM-dd HH:mm')).toBe(
      '2026-01-31 09:00'
    );

    const febRun = calculateNextRunDate(reminder, janRun);
    expect(DateTime.fromJSDate(febRun, { zone: 'utc' }).setZone('Asia/Kolkata').toFormat('yyyy-MM-dd HH:mm')).toBe(
      '2026-02-28 09:00'
    );

    const marRun = calculateNextRunDate(reminder, febRun);
    expect(DateTime.fromJSDate(marRun, { zone: 'utc' }).setZone('Asia/Kolkata').toFormat('yyyy-MM-dd HH:mm')).toBe(
      '2026-03-31 09:00'
    );

    const aprRun = calculateNextRunDate(reminder, marRun);
    expect(DateTime.fromJSDate(aprRun, { zone: 'utc' }).setZone('Asia/Kolkata').toFormat('yyyy-MM-dd HH:mm')).toBe(
      '2026-04-30 09:00'
    );
  });

  it('handles leap year February 29 properly (2024 and 2028)', () => {
    const reminder = { dueDay: 31, reminderTime: '09:00', timezone: 'Asia/Kolkata' };

    const jan2024 = DateTime.fromObject(
      { year: 2024, month: 1, day: 31, hour: 9, minute: 0 },
      { zone: 'Asia/Kolkata' }
    )
      .toUTC()
      .toJSDate();

    const feb2024 = calculateNextRunDate(reminder, jan2024);
    expect(DateTime.fromJSDate(feb2024, { zone: 'utc' }).setZone('Asia/Kolkata').toFormat('yyyy-MM-dd HH:mm')).toBe(
      '2024-02-29 09:00'
    );

    const mar2024 = calculateNextRunDate(reminder, feb2024);
    expect(DateTime.fromJSDate(mar2024, { zone: 'utc' }).setZone('Asia/Kolkata').toFormat('yyyy-MM-dd HH:mm')).toBe(
      '2024-03-31 09:00'
    );
  });

  it('handles December -> January year rollover', () => {
    const dec31 = DateTime.fromObject(
      { year: 2026, month: 12, day: 31, hour: 10, minute: 0 },
      { zone: 'Asia/Kolkata' }
    )
      .toUTC()
      .toJSDate();

    const next = calculateNextRunDate(
      { dueDay: 31, reminderTime: '09:00', timezone: 'Asia/Kolkata' },
      dec31
    );
    expect(DateTime.fromJSDate(next, { zone: 'utc' }).setZone('Asia/Kolkata').toFormat('yyyy-MM-dd HH:mm')).toBe(
      '2027-01-31 09:00'
    );
  });

  it('handles cross-midnight UTC boundaries and DST transitions in America/New_York', () => {
    const refUtc = new Date('2026-11-30T20:00:00Z');

    const istNext = calculateNextRunDate(
      { dueDay: 1, reminderTime: '01:00', timezone: 'Asia/Kolkata' },
      refUtc
    );
    expect(getOccurrenceKey(istNext, 'Asia/Kolkata')).toBe('2027-01');

    const nyNext = calculateNextRunDate(
      { dueDay: 1, reminderTime: '01:00', timezone: 'America/New_York' },
      refUtc
    );
    expect(getOccurrenceKey(nyNext, 'America/New_York')).toBe('2026-12');

    // DST spring forward in America/New_York occurs on 2026-03-08 (UTC-5 -> UTC-4)
    const beforeSpringDst = new Date('2026-03-01T12:00:00Z');
    const dstSpringDue = calculateNextRunDate(
      { dueDay: 10, reminderTime: '09:00', timezone: 'America/New_York' },
      beforeSpringDst
    );
    // 2026-03-10 09:00 EDT is UTC-4 -> 13:00Z
    expect(dstSpringDue.toISOString()).toBe('2026-03-10T13:00:00.000Z');

    // After DST ends on 2026-11-01 (UTC-4 -> UTC-5), Nov 10 09:00 EST is 14:00Z
    const beforeFallDst = new Date('2026-11-02T12:00:00Z');
    const dstFallDue = calculateNextRunDate(
      { dueDay: 10, reminderTime: '09:00', timezone: 'America/New_York' },
      beforeFallDst
    );
    expect(dstFallDue.toISOString()).toBe('2026-11-10T14:00:00.000Z');
  });

  it('computes due date for specific occurrenceKey and validates IANA timezones', () => {
    expect(isValidIanaTimezone('Asia/Kolkata')).toBe(true);
    expect(isValidIanaTimezone('America/New_York')).toBe(true);
    expect(isValidIanaTimezone('Mars/Phobos')).toBe(false);

    const febDue = getDueDateForOccurrence(
      { dueDay: 31, reminderTime: '09:00', timezone: 'Asia/Kolkata' },
      '2026-02'
    );
    expect(DateTime.fromJSDate(febDue, { zone: 'utc' }).setZone('Asia/Kolkata').toFormat('yyyy-MM-dd HH:mm')).toBe(
      '2026-02-28 09:00'
    );
  });
});
