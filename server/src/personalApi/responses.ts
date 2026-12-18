import { createHash } from 'node:crypto';
import { PERSONAL_API_VERSION, type AttemptItem, type TodayResponse } from '../../../shared/personalApi';
import { attemptDataSchema } from '../../../shared/protocol';
import type { Problem } from '../../../src/data/problems';
import { activityOn, isCodingAttempt, streakOn } from '../../../src/lib/activity';
import { buildCatalog } from '../../../src/lib/catalog';
import { buildDailyPlan } from '../../../src/lib/dailyPlan';
import { diffDays } from '../../../src/lib/dates';
import { dueState, needsRewrite, type DueState } from '../../../src/lib/stats';
import { stuckKinds } from '../../../src/lib/stuck';
import { addDay, localTime, startOfLocalDay } from '../time';
import type { PlanRecords } from './records';

// 個人 API 回傳的內容。今天的計畫一律交給 buildDailyPlan（跟網頁的今天頁同一個函式），這裡只挑要給的欄位：
// 不回傳筆記、逐字稿、AI 回饋、卡在哪的那句話這些私人的內容。

const leetcodeUrl = (slug: string) => `https://leetcode.com/problems/${slug}/`;

function problemRef(problem: Problem, withPattern: boolean) {
  return {
    id: problem.id,
    title: problem.title,
    slug: problem.slug,
    url: leetcodeUrl(problem.slug),
    difficulty: problem.difficulty,
    premium: problem.premium,
    custom: problem.custom,
    ...(withPattern ? { pattern: problem.pattern } : {}),
  };
}

export function buildTodayResponse(input: {
  records: PlanRecords;
  now: Date;
  timeZone: string;
  dataVersion: string;
}): TodayResponse {
  const { records, now, timeZone } = input;
  const date = localTime(now, timeZone).day;
  const plan = buildDailyPlan({
    today: date,
    settings: records.settings,
    customProblems: records.customProblems,
    attempts: records.attempts,
    mocks: records.mocks,
    companies: records.companies,
  });
  const { settings, sprint, sprintDay, progress } = plan;
  const pulled = new Set(plan.reviews.pulled.map((p) => p.id));

  const reviewItems = plan.reviews.today.map((problem) => {
    const state = progress.get(problem.id)!;
    // 衝刺提前排的還沒到期；其他的都到期了（dueState 不會是 later）
    const status = pulled.has(problem.id) ? 'sprintEarly' : (dueState(state, date) as Exclude<DueState, 'later'>);
    return {
      // 複習的題已經做過，跟今天頁一樣寫題型
      ...problemRef(problem, true),
      dueOn: state.due,
      overdueDays: Math.max(0, diffDays(state.due, date)),
      status,
      rewrite: needsRewrite(state),
      lastRating: state.lastRating,
      lastPracticedOn: state.lastDay,
    } as const;
  });

  const showPatterns = settings.showPatterns ?? false;
  const adapt = plan.newProblems.adapt?.state;

  return {
    apiVersion: PERSONAL_API_VERSION,
    generatedAt: now.toISOString(),
    dataVersion: input.dataVersion,
    timezone: timeZone,
    date,
    dayEndsAt: startOfLocalDay(addDay(date, 1), timeZone).toISOString(),
    activity: activityOn(date, records),
    streak: streakOn(date, records),
    reviews: {
      items: reviewItems,
      dueTotal: plan.reviews.due.length,
      later: plan.reviews.later,
      doneToday: plan.reviews.doneToday,
      dailyCap: settings.maxReviews ?? null,
    },
    newProblems: {
      items: plan.newProblems.picks.map((pick) => ({ ...problemRef(pick.problem, showPatterns), reason: pick.reason })),
      dailyGoal: sprintDay ? sprintDay.newProblems.length : settings.dailyNew,
      startedToday: plan.newProblems.startedToday,
      untouched: plan.newProblems.untouched,
      list: settings.activeList,
      easierToday: adapt === 'easier' || adapt === 'easierTopUp',
    },
    sprint: sprint
      ? {
          interviewDate: sprint.sprint.date,
          daysLeft: sprint.daysLeft,
          phase: sprintDay?.phase ?? null,
          minutesToday: sprintDay?.budget ?? null,
        }
      : null,
  };
}

/** 今天的回應的 ETag：內容（不含 generatedAt）的雜湊，內容一樣就回 304 */
export function todayEtag(body: TodayResponse): string {
  const content = JSON.stringify({ ...body, generatedAt: null });
  return `"${createHash('sha256').update(content).digest('base64url').slice(0, 32)}"`;
}

/** 練習紀錄的一筆：刪掉的只有 uid 和時間；格式不對的（舊版本留下的）略過 */
export function toAttemptItem(
  row: { key: string; data: unknown; deleted: boolean; updatedAt: number },
  titles: ReadonlyMap<number, string>,
): AttemptItem | null {
  const changedAt = new Date(row.updatedAt).toISOString();
  if (row.deleted) return { uid: row.key, deleted: true, changedAt };
  const parsed = attemptDataSchema.safeParse(row.data);
  if (!parsed.success) return null;
  const a = parsed.data;
  return {
    uid: row.key,
    deleted: false,
    changedAt,
    problemId: a.problemId,
    title: titles.get(a.problemId) ?? null,
    day: a.day,
    at: a.at,
    mode: a.mode,
    countsAsPractice: a.mode !== 'import',
    coding: isCodingAttempt(a),
    rating: a.rating,
    minutes: a.minutes ?? null,
    hints: a.hints ?? 0,
    sawSolution: a.sawSolution ?? false,
    stuck: stuckKinds(a.stuck),
    recalled: a.recalled === true,
    editedAt: a.editedAt ?? null,
  };
}

/** 題號 → 題名：內建的題目加上這個帳號自己新增的 */
export function titlesOf(customProblems: readonly Problem[]): Map<number, string> {
  return new Map(buildCatalog([...customProblems]).problems.map((p) => [p.id, p.title]));
}
