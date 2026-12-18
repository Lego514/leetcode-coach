// 時區的換算：每日提醒和個人 API 都要知道「使用者那裡現在是哪一天」。
// 一律用 Intl 照 IANA 時區算，日光節約時間（一天 23 或 25 小時）由時區資料處理，不自己加減小時。

/** 某個時區現在的日期（YYYY-MM-DD）和幾點 */
export function localTime(now: Date, timeZone: string): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { day: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) };
}

/** 是不是認得的 IANA 時區 */
export function validTimeZone(timeZone: string): boolean {
  if (!timeZone || timeZone.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function addDay(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const MINUTE = 60_000;
/** 時區跟 UTC 最多差多少（UTC-12 到 UTC+14），多留一點 */
const MAX_OFFSET_MIN = 15 * 60;

/**
 * 那個時區的某一天從什麼時候開始（那天的第一刻）。
 * 在「那天的午夜當作 UTC」前後 15 小時裡二分搜尋，找第一個當地日期已經是這天的分鐘：
 * 日光節約時間在午夜切換、午夜不存在的時區，找到的就是那天實際開始的時間
 */
export function startOfLocalDay(day: string, timeZone: string): Date {
  const wall = Date.parse(`${day}T00:00:00Z`) / MINUTE;
  let lo = wall - MAX_OFFSET_MIN;
  let hi = wall + MAX_OFFSET_MIN;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (localTime(new Date(mid * MINUTE), timeZone).day >= day) hi = mid;
    else lo = mid;
  }
  return new Date(hi * MINUTE);
}
