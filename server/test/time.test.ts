import { describe, expect, it } from 'vitest';
import { addDay, localTime, startOfLocalDay, validTimeZone } from '../src/time';

const HOUR = 60 * 60 * 1000;

describe('local days in an IANA time zone', () => {
  it('changes the day at local midnight, not at UTC midnight', () => {
    // 美東 9/16 23:30（夏令時間，UTC-4）已經是 UTC 的 9/17
    expect(localTime(new Date('2026-09-17T03:30:00Z'), 'America/New_York').day).toBe('2026-09-16');
    expect(localTime(new Date('2026-09-17T04:00:00Z'), 'America/New_York').day).toBe('2026-09-17');
    // 同一刻在台北已經是 9/17 中午
    expect(localTime(new Date('2026-09-17T03:30:00Z'), 'Asia/Taipei').day).toBe('2026-09-17');
  });

  it('finds when a day starts, with standard and daylight time', () => {
    expect(startOfLocalDay('2026-01-15', 'America/New_York').toISOString()).toBe('2026-01-15T05:00:00.000Z');
    expect(startOfLocalDay('2026-07-15', 'America/New_York').toISOString()).toBe('2026-07-15T04:00:00.000Z');
    expect(startOfLocalDay('2026-07-15', 'Asia/Taipei').toISOString()).toBe('2026-07-14T16:00:00.000Z');
    expect(startOfLocalDay('2026-07-15', 'UTC').toISOString()).toBe('2026-07-15T00:00:00.000Z');
  });

  it('makes the spring-forward day 23 hours and the fall-back day 25 hours long', () => {
    // 2026 年美國 3/8 凌晨 2 點跳到 3 點、11/1 凌晨 2 點退回 1 點
    const length = (day: string) => startOfLocalDay(addDay(day, 1), 'America/New_York').getTime() - startOfLocalDay(day, 'America/New_York').getTime();
    expect(length('2026-03-08')).toBe(23 * HOUR);
    expect(length('2026-11-01')).toBe(25 * HOUR);
    expect(length('2026-11-02')).toBe(24 * HOUR);
    // 跳過的那一小時和重複的那一小時，日期都還是同一天
    expect(localTime(new Date('2026-03-08T07:30:00Z'), 'America/New_York')).toEqual({ day: '2026-03-08', hour: 3 });
    expect(localTime(new Date('2026-11-01T05:30:00Z'), 'America/New_York')).toEqual({ day: '2026-11-01', hour: 1 });
    expect(localTime(new Date('2026-11-01T06:30:00Z'), 'America/New_York')).toEqual({ day: '2026-11-01', hour: 1 });
  });

  it('starts the day at the first real minute where daylight time begins at midnight', () => {
    // 智利 2026-09-06 午夜跳到凌晨 1 點：那天從當地 1 點（UTC 04:00）開始
    const start = startOfLocalDay('2026-09-06', 'America/Santiago');
    expect(localTime(start, 'America/Santiago').day).toBe('2026-09-06');
    expect(localTime(new Date(start.getTime() - 60_000), 'America/Santiago').day).toBe('2026-09-05');
  });

  it('accepts IANA names and rejects anything else', () => {
    expect(validTimeZone('America/New_York')).toBe(true);
    expect(validTimeZone('Asia/Taipei')).toBe(true);
    expect(validTimeZone('UTC')).toBe(true);
    expect(validTimeZone('Mars/Olympus_Mons')).toBe(false);
    expect(validTimeZone('')).toBe(false);
    expect(validTimeZone('x'.repeat(65))).toBe(false);
  });
});
