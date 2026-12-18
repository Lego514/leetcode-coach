import type { Collection } from '../../shared/constants';
import type { SyncChange } from '../../shared/protocol';
import { demoData } from '../../src/lib/demo';

// 個人 API 的測試和 docs/api-examples/ 的範例用的資料：網頁的示範資料（六週的練習、講解、卡片、行為面試），
// 換成同步上傳的變更，跟網頁載入示範資料後同步上去的一樣。uid 照順序編，每次跑都一樣。

export function sequentialUids(): () => string {
  let counter = 0;
  return () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;
}

export const change = (collection: Collection, key: string, data: unknown, updatedAt = 1000): SyncChange => ({
  collection,
  key,
  updatedAt,
  deleted: false,
  data,
});

export function attempt(problemId: number, day: string, extra: Record<string, unknown> = {}) {
  return { problemId, day, at: `${day}T15:00:00.000Z`, rating: 'solo', mode: 'practice', minutes: 20, ...extra };
}

const strip = (record: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));

/** 記錄當下的時間（網頁同步時的 updatedAt）：練習紀錄的 at、講解和行為面試的 startedAt */
const savedAt = (record: Record<string, unknown>) => Date.parse(String(record.at ?? record.startedAt));

/** 示範資料換成同步的變更；stories、boards 不在個人 API 裡，不用上傳 */
export function demoChanges(day: string, uid: () => string): SyncChange[] {
  const demo = demoData(day, uid);
  const settingsAt = Date.parse(`${demo.attempts[0].day}T12:00:00.000Z`);
  return [
    ...demo.settings.map((s) => change('settings', 'app', strip(s, 'key'), settingsAt)),
    ...demo.attempts.map((a) => change('attempts', a.uid as string, strip(a, 'uid'), savedAt(a))),
    ...demo.mocks.map((m) => change('mocks', m.uid as string, strip(m, 'uid'), savedAt(m))),
    ...demo.cardReviews.map((c) => change('cardReviews', c.uid as string, strip(c, 'uid'), savedAt(c))),
    ...demo.rehearsals.map((r) => change('rehearsals', r.uid as string, strip(r, 'uid'), savedAt(r))),
  ];
}
