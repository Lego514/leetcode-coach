import { beforeEach, describe, expect, it } from 'vitest';
import { buildDailyPlan, buildProgress } from '../lib/dailyPlan';
import { addCustomProblem, deleteAttempt, recordAttempt, saveMock, updateAttempt, updateSettings } from './actions';
import { db } from './db';
import { wipeLocalData } from './sync';

// 網頁一筆一筆記錄時，只重算那一題的排程存進 IndexedDB；給 To-Do 讀的 API 每次從全部的紀錄重算（buildProgress）。
// 兩條路要算出一模一樣的排程，今天頁和 API 說的複習題才會一樣。

beforeEach(async () => {
  await wipeLocalData(db);
});

const at = (day: string, hour = 15) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00.000Z`);

async function recomputedFromTables() {
  return buildProgress({
    attempts: await db.attempts.toArray(),
    mocks: await db.mocks.toArray(),
    customProblems: await db.customProblems.toArray(),
    settings: await db.settings.get('app'),
  });
}

describe('the schedule the app stores and the one the API recomputes', () => {
  it('match after recording, editing, deleting, explaining and adding your own problem', async () => {
    await updateSettings({ retention: 0.85 });
    await addCustomProblem({ id: 3001, title: 'My Own Problem', slug: 'my-own-problem', difficulty: 'Medium', pattern: 'graphs' });
    await recordAttempt(217, 'solo', { minutes: 6, day: '2026-09-01', at: at('2026-09-01') });
    await recordAttempt(217, 'solo', { minutes: 5, mode: 'review', day: '2026-09-05', at: at('2026-09-05') });
    await recordAttempt(242, 'hint', { minutes: 25, hints: 2, stuck: ['pattern'], day: '2026-09-02', at: at('2026-09-02') });
    // 記錯的一筆，等一下刪掉
    await recordAttempt(1, 'fail', { minutes: 40, day: '2026-09-03', at: at('2026-09-03') });
    await recordAttempt(704, 'solution', { minutes: 35, hints: 3, sawSolution: true, day: '2026-09-04', at: at('2026-09-04') });
    await recordAttempt(704, 'hint', { mode: 'review', recalled: true, day: '2026-09-08', at: at('2026-09-08') });
    await recordAttempt(3001, 'hint', { minutes: 30, hints: 1, day: '2026-09-06', at: at('2026-09-06') });
    await recordAttempt(15, 'solo', { mode: 'import', delayDays: 10, day: '2026-09-06', at: at('2026-09-06') });
    // 很快解出、前後 3 天內講得清楚：FSRS 的 Easy
    await recordAttempt(238, 'solo', { minutes: 8, day: '2026-09-07', at: at('2026-09-07') });
    await saveMock({ problemId: 238, kind: 'explain', day: '2026-09-07', startedAt: at('2026-09-07', 18).toISOString(), limitSec: 120, usedSec: 100, steps: ['insight', 'structure', 'walkthrough', 'complexity', 'edge'], clarity: 1, reflection: '' });

    const toEdit = (await db.attempts.where('problemId').equals(242).first())!;
    await updateAttempt(toEdit.uid, { rating: 'solo', minutes: 12 }, at('2026-09-09'));
    const toDelete = (await db.attempts.where('problemId').equals(1).first())!;
    await deleteAttempt(toDelete.uid, at('2026-09-09'));

    const stored = new Map((await db.progress.toArray()).map((p) => [p.problemId, p]));
    const recomputed = await recomputedFromTables();
    expect([...stored.keys()].sort((a, b) => a - b)).toEqual([15, 217, 238, 242, 704, 3001]);
    expect(recomputed).toEqual(stored);
  });

  it('give the same Today plan whether the stored schedule is passed in or recomputed', async () => {
    await updateSettings({ dailyNew: 2, maxReviews: 2, sprint: { date: '2026-09-25', weekdayMinutes: 60, weekendMinutes: 120, reviewDays: 2 } });
    for (const [id, day, rating] of [
      [217, '2026-08-20', 'solo'],
      [242, '2026-08-21', 'hint'],
      [1, '2026-08-22', 'solution'],
      [49, '2026-08-25', 'fail'],
      [347, '2026-08-28', 'hint'],
      [238, '2026-09-01', 'solo'],
    ] as const) {
      await recordAttempt(id, rating, { minutes: 20, day, at: at(day) });
    }
    await recordAttempt(36, 'solo', { minutes: 15, day: '2026-09-16', at: at('2026-09-16') });
    const today = '2026-09-16';
    const settings = (await db.settings.get('app'))!;
    const customProblems = await db.customProblems.toArray();
    const attempts = await db.attempts.toArray();
    const mocks = await db.mocks.toArray();
    const stored = new Map((await db.progress.toArray()).map((p) => [p.problemId, p]));

    const fromStored = buildDailyPlan({ today, settings, customProblems, attempts, progress: stored });
    const fromRecords = buildDailyPlan({ today, settings, customProblems, attempts, mocks });
    const ids = (plan: typeof fromStored) => ({
      reviews: plan.reviews.today.map((p) => p.id),
      later: plan.reviews.later,
      doneToday: plan.reviews.doneToday,
      picks: plan.newProblems.picks.map((p) => [p.problem.id, p.reason]),
      sprintDay: plan.sprintDay && { phase: plan.sprintDay.phase, budget: plan.sprintDay.budget, pulled: plan.sprintDay.pulled.map((p) => p.id) },
    });
    expect(ids(fromRecords)).toEqual(ids(fromStored));
    // 上限 2 題：到期的題超過 2 題，其他的留到之後
    expect(fromStored.reviews.shown).toHaveLength(2);
    expect(fromStored.reviews.later).toBeGreaterThan(0);
    expect(fromStored.sprintDay?.phase).toBe('learn');
  });
});
