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
    // 2026-03-05 08:30 IST = 2026-03-05T03:00:00Z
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

  it('handles dueDay 31 across Jan -> Feb -> Mar -> Apr in non-leap year (2026) without day drift', () => {
    const reminder = { dueDay: 31, reminderTime: '09:00', timezone: 'Asia/Kolkata' };

    // Jan 15 -> Jan 31
    const janRef = new Date('2026-01-15T00:00:00Z');
    const janRun = calculateNextRunDate(reminder, janRef);
    expect(DateTime.fromJSDate(janRun, { zone: 'utc' }).setZone('Asia/Kolkata').toFormat('yyyy-MM-dd HH:mm')).toBe(
      '2026-01-31 09:00'
    );

    // At Jan 31 09:00 IST -> Feb 28 (non-leap year!)
    const febRun = calculateNextRunDate(reminder, janRun);
    expect(DateTime.fromJSDate(febRun, { zone: 'utc' }).setZone('Asia/Kolkata').toFormat('yyyy-MM-dd HH:mm')).toBe(
      '2026-02-28 09:00'
    );

    // At Feb 28 09:00 IST -> Mar 31 (must NOT drift to Mar 28!)
    const marRun = calculateNextRunDate(reminder, febRun);
    expect(DateTime.fromJSDate(marRun, { zone: 'utc' }).setZone('Asia/Kolkata').toFormat('yyyy-MM-dd HH:mm')).toBe(
      '2026-03-31 09:00'
    );

    // At Mar 31 09:00 IST -> Apr 30
    const aprRun = calculateNextRunDate(reminder, marRun);
    expect(DateTime.fromJSDate(aprRun, { zone: 'utc' }).setZone('Asia/Kolkata').toFormat('yyyy-MM-dd HH:mm')).toBe(
      '2026-04-30 09:00'
    );
  });

  it('handles leap year February 29 properly (2024 and 2028)', () => {
    const reminder = { dueDay: 31, reminderTime: '09:00', timezone: 'Asia/Kolkata' };

    // At Jan 31 2024 09:00 IST -> Feb 29 2024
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

    // At Feb 29 2024 09:00 IST -> Mar 31 2024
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

  it('handles cross-midnight UTC vs local timezone boundaries accurately', () => {
    // 2026-11-30T20:00:00Z is 2026-12-01 01:30 IST (already Dec 1 in Kolkata!)
    // but in America/New_York it is 2026-11-30 15:00 EST (still Nov 30!).
    const refUtc = new Date('2026-11-30T20:00:00Z');

    const istNext = calculateNextRunDate(
      { dueDay: 1, reminderTime: '01:00', timezone: 'Asia/Kolkata' },
      refUtc
    );
    // 01:00 IST on Dec 1 already passed (it's 01:30 IST), so next is 2027-01-01 01:00 IST
    expect(getOccurrenceKey(istNext, 'Asia/Kolkata')).toBe('2027-01');

    const nyNext = calculateNextRunDate(
      { dueDay: 1, reminderTime: '01:00', timezone: 'America/New_York' },
      refUtc
    );
    // In NY it is still Nov 30, so Dec 1 01:00 EST is upcoming!
    expect(getOccurrenceKey(nyNext, 'America/New_York')).toBe('2026-12');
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
