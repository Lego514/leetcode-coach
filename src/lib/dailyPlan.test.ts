import { describe, expect, it } from 'vitest';
import type { AttemptRecord } from '../store/db';
import { buildCatalog, problemsInList } from './catalog';
import { buildDailyPlan } from './dailyPlan';
import { DEFAULT_SETTINGS } from './defaultSettings';

// buildDailyPlan 是今天頁、複習頁和給 To-Do 讀的 API 共用的。網頁和 API 用同一份紀錄算出一樣的結果，
// 在 src/store/dailyPlan.test.ts 和 server/test/personalApi.test.ts 檢查；這裡檢查它自己的規則。

const TODAY = '2026-09-16';
const neetcode = problemsInList(buildCatalog([]), 'neetcode150');

function attempt(problemId: number, day: string, extra: Partial<AttemptRecord> = {}): AttemptRecord {
  return { uid: `${problemId}-${day}-${extra.mode ?? 'practice'}`, problemId, day, at: `${day}T15:00:00.000Z`, rating: 'solo', mode: 'practice', minutes: 20, ...extra };
}

describe('the daily plan', () => {
  it('uses the default settings for someone who never opened settings', () => {
    const plan = buildDailyPlan({ today: TODAY, customProblems: [], attempts: [] });
    expect(plan.settings).toEqual(DEFAULT_SETTINGS);
    expect(plan.reviews).toMatchObject({ due: [], shown: [], later: 0, pulled: [], today: [], doneToday: 0, cap: undefined });
    // NeetCode 150 照路線圖，第一題是清單的第一題，之後會穿插別的題型
    expect(plan.newProblems.picks).toHaveLength(3);
    expect(plan.newProblems.picks[0]).toMatchObject({ problem: { id: neetcode[0].id }, reason: 'next' });
    expect(plan.sprint).toBeNull();
    expect(plan.sprintDay).toBeNull();
  });

  it('lists due reviews under the daily cap, more with extra reviews, and counts reviews already done', () => {
    const attempts = [217, 242, 1, 49, 347].map((id) => attempt(id, '2026-08-01', { rating: 'hint', hints: 2 }));
    const settings = { ...DEFAULT_SETTINGS, maxReviews: 3 };
    const plan = buildDailyPlan({ today: TODAY, settings, customProblems: [], attempts });
    expect(plan.reviews.due).toHaveLength(5);
    expect(plan.reviews.shown).toHaveLength(3);
    expect(plan.reviews.later).toBe(2);
    expect(buildDailyPlan({ today: TODAY, settings, customProblems: [], attempts, extraReviews: 2 }).reviews.shown).toHaveLength(5);

    // 今天已經複習了一題：今天的上限少一題
    const reviewed = [...attempts, attempt(217, TODAY, { mode: 'review' })];
    const after = buildDailyPlan({ today: TODAY, settings, customProblems: [], attempts: reviewed });
    expect(after.reviews.doneToday).toBe(1);
    expect(after.reviews.shown).toHaveLength(2);
  });

  it('adds one more new problem for each extra asked for', () => {
    const plan = buildDailyPlan({ today: TODAY, customProblems: [], attempts: [], extraNew: 1 });
    expect(plan.newProblems.picks).toHaveLength(4);
  });

  it('puts your own problems in the catalog and schedules them', () => {
    const custom = { id: 3001, slug: 'my-own-problem', title: 'My Own Problem', difficulty: 'Medium' as const, pattern: 'graphs' as const, premium: false, custom: true };
    const plan = buildDailyPlan({ today: TODAY, customProblems: [custom], attempts: [attempt(3001, '2026-08-01', { rating: 'fail' })] });
    expect(plan.catalog.byId.get(3001)?.title).toBe('My Own Problem');
    expect(plan.reviews.today.map((p) => p.id)).toContain(3001);
  });

  it('follows a sprint until the interview, then stops planning days', () => {
    const settings = { ...DEFAULT_SETTINGS, sprint: { date: '2026-09-20', weekdayMinutes: 90, weekendMinutes: 180, reviewDays: 2 } };
    const plan = buildDailyPlan({ today: TODAY, settings, customProblems: [], attempts: [] });
    expect(plan.sprint?.daysLeft).toBe(4);
    expect(plan.sprintDay).toMatchObject({ phase: 'learn', budget: 90 });
    expect(plan.newProblems.picks.map((p) => p.problem.id)).toEqual(plan.sprintDay!.newProblems.map((p) => p.problem.id));
    const onTheDay = buildDailyPlan({ today: '2026-09-20', settings, customProblems: [], attempts: [] });
    expect(onTheDay.sprint?.daysLeft).toBe(0);
    expect(onTheDay.sprintDay).toBeNull();
  });
});
