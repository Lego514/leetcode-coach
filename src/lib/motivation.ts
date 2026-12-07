import { PATTERN_ORDER, type PatternId } from '../data/patterns';
import { DIFFICULTIES } from '../../shared/constants';
import type { Difficulty, Problem } from '../data/problems';
import { addDays, type Day } from './dates';
import { recallOn, replay, stageOf, type Rating, type ReviewState, type StageInput } from './srs';

// 讓人想繼續刷的東西：看得到自己變強（題型等級、準備度、每週回顧）和「征服」的時刻。
// 全部從練習紀錄和複習排程算出來，不另外存。

type StateLike = Pick<ReviewState, 'interval'> & Partial<Pick<ReviewState, 'stability' | 'lastReview'>> & { lastRating: Rating };
type StateMap = ReadonlyMap<number, StateLike>;

interface AttemptLike {
  problemId: number;
  day: Day;
  at: string;
  rating: Rating;
  mode: string;
  minutes?: number;
  delayDays?: number;
  recalled?: boolean;
}

/** 現在還記得的機率至少這麼多，才算「會了」 */
export const READY_RECALL = 0.7;

/**
 * 這題現在會不會：最近一次是自己解出，而且現在還記得（機率至少 READY_RECALL）。
 * 看了提示或解答的題目，要自己重寫出來才算
 */
export function isReady(state: StateLike | undefined, today: Day): boolean {
  if (!state || state.lastRating !== 'solo') return false;
  // 舊版的紀錄沒有穩定度，最近一次自己解出就算
  return (recallOn(state, today) ?? 1) >= READY_RECALL;
}

export interface Readiness {
  /** 會了：現在解得出來（isReady） */
  ready: number;
  /** 做過：練過一次以上（會了的一定也做過） */
  started: number;
  total: number;
  byDifficulty: { difficulty: Difficulty; ready: number; started: number; total: number }[];
}

/** 準備度：清單裡現在會的題目佔多少，也分難度算；同時算做過幾題，畫面上兩個數字放在同一條 */
export function readiness(problems: readonly Problem[], progress: StateMap, today: Day): Readiness {
  const byDifficulty = DIFFICULTIES.map((difficulty) => ({ difficulty, ready: 0, started: 0, total: 0 }));
  let ready = 0;
  let started = 0;
  for (const p of problems) {
    const row = byDifficulty.find((d) => d.difficulty === p.difficulty)!;
    const state = progress.get(p.id);
    row.total += 1;
    if (state) {
      started += 1;
      row.started += 1;
    }
    if (isReady(state, today)) {
      ready += 1;
      row.ready += 1;
    }
  }
  return { ready, started, total: problems.length, byDifficulty };
}

/** 0 到 100 的百分比；沒有題目時是 0 */
export const percent = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((part / whole) * 100));

/** 某一天開始之前的排程：只重播那天以前的紀錄，用來跟過去比較準備度 */
export function progressBefore(
  attempts: readonly AttemptLike[],
  day: Day,
  retention: number,
  targets?: ReadonlyMap<number, number>,
): Map<number, StateLike> {
  const groups = new Map<number, AttemptLike[]>();
  for (const a of attempts) {
    if (a.day >= day) continue;
    groups.set(a.problemId, [...(groups.get(a.problemId) ?? []), a]);
  }
  const map = new Map<number, StateLike>();
  for (const [id, list] of groups) {
    const sorted = [...list].sort((a, b) => a.at.localeCompare(b.at));
    map.set(id, { ...replay(sorted, retention, targets?.get(id))!, lastRating: sorted[sorted.length - 1].rating });
  }
  return map;
}

/**
 * 題型等級：
 * 0 還沒開始、1 練習中、2 會了（至少四成的題目現在會）、3 精通（八成的題目現在會，而且已經隔一週以上複習）
 */
export type PatternLevel = 0 | 1 | 2 | 3;
export const PATTERN_LEVELS: PatternLevel[] = [0, 1, 2, 3];

export interface PatternProgress {
  pattern: PatternId;
  level: PatternLevel;
  ready: number;
  total: number;
}

export function patternLevels(problems: readonly Problem[], progress: StateMap, today: Day): PatternProgress[] {
  return PATTERN_ORDER.flatMap((pattern) => {
    const list = problems.filter((p) => p.pattern === pattern);
    if (list.length === 0) return [];
    const states = list.map((p) => progress.get(p.id));
    const readyStates = states.filter((s) => isReady(s, today));
    const ready = readyStates.length;
    const settled = readyStates.filter((s) => stageOf(s) !== 'learning').length;
    const level: PatternLevel =
      settled >= Math.ceil(list.length * 0.8) ? 3 : ready >= Math.ceil(list.length * 0.4) ? 2 : states.some(Boolean) ? 1 : 0;
    return [{ pattern, level, ready, total: list.length }];
  });
}

export interface Conquest {
  problemId: number;
  day: Day;
  at: string;
  /** 上一次寫的時候怎麼了（看了提示、看了解答、還不懂） */
  from: Rating;
}

/**
 * 「征服」：之前靠提示、看了解答或還不懂，後來自己寫出來。回傳每次征服的題目、日子和上次的結果。
 * 只看真的寫程式的紀錄：複習頁只回想（recalled）的不算，也不蓋掉上次寫的結果；批次標記的舊題也不算
 */
export function conquests(attempts: readonly AttemptLike[]): Conquest[] {
  const sorted = attempts.filter((a) => a.mode !== 'import' && !a.recalled).sort((a, b) => a.at.localeCompare(b.at));
  const last = new Map<number, Rating>();
  const result: Conquest[] = [];
  for (const a of sorted) {
    const prev = last.get(a.problemId);
    if (a.rating === 'solo' && prev !== undefined && prev !== 'solo') result.push({ problemId: a.problemId, day: a.day, at: a.at, from: prev });
    last.set(a.problemId, a.rating);
  }
  return result;
}

/** 最新的一次紀錄征服了這題嗎：是的話回傳上次寫的結果（慶祝訊息用） */
export function conqueredNow(attempts: readonly AttemptLike[]): Rating | undefined {
  const latest = attempts.filter((a) => a.mode !== 'import').reduce<AttemptLike | undefined>((max, a) => (!max || a.at > max.at ? a : max), undefined);
  if (!latest) return undefined;
  return conquests(attempts).find((c) => c.at === latest.at && c.problemId === latest.problemId)?.from;
}

export interface WeekSummary {
  /** 有練習的天數（練題目或做微複習） */
  days: number;
  /** 練了幾次題目（含複習） */
  sessions: number;
  /** 第一次做的新題 */
  newProblems: number;
  /** 征服了幾題 */
  conquered: number;
  /** 自己解出的次數 */
  solo: number;
  minutes: number;
}

/** 一週（start 起 7 天）的摘要 */
export function weekSummary(attempts: readonly AttemptLike[], otherDays: readonly Day[], start: Day): WeekSummary {
  const end = addDays(start, 7);
  const inWeek = (day: Day) => day >= start && day < end;
  const practiced = attempts.filter((a) => a.mode !== 'import');
  const week = practiced.filter((a) => inWeek(a.day));
  const firstDay = new Map<number, Day>();
  for (const a of practiced) {
    const prev = firstDay.get(a.problemId);
    if (!prev || a.day < prev) firstDay.set(a.problemId, a.day);
  }
  return {
    days: new Set([...week.map((a) => a.day), ...otherDays.filter(inWeek)]).size,
    sessions: week.length,
    newProblems: [...firstDay.values()].filter(inWeek).length,
    conquered: conquests(attempts).filter((c) => inWeek(c.day)).length,
    solo: week.filter((a) => a.rating === 'solo').length,
    minutes: week.reduce((sum, a) => sum + (a.minutes ?? 0), 0),
  };
}

/**
 * 做完一題之後，這題的題型有沒有升級（升到上手或開花才慶祝；開始練一個新題型不算）。
 * before、after 是這題做之前和之後整份排程。征服看練習紀錄（conqueredNow），不看排程：只回想的不算
 */
export type Win = { kind: 'levelUp'; pattern: PatternId; level: PatternLevel };

export function winsFor(problem: Problem, list: readonly Problem[], before: StateMap, after: StateMap, today: Day): Win[] {
  if (!list.some((p) => p.id === problem.id)) return [];
  const inPattern = list.filter((p) => p.pattern === problem.pattern);
  const levelBefore = patternLevels(inPattern, before, today)[0]?.level ?? 0;
  const levelAfter = patternLevels(inPattern, after, today)[0]?.level ?? 0;
  return levelAfter > levelBefore && levelAfter >= 2 ? [{ kind: 'levelUp', pattern: problem.pattern, level: levelAfter }] : [];
}

/**
 * 下一個目標：最快能達成的那一個，讓人知道「再一點就到了」。
 * 先看已經開始的題型還差幾題升到「會了」；都沒有的話，看準備度到下一個 5% 還差幾題
 */
export type Milestone =
  | { kind: 'pattern'; pattern: PatternId; needed: number; level: PatternLevel; sprouts: number }
  | { kind: 'readiness'; needed: number; percent: number };

export function nextMilestone(problems: readonly Problem[], progress: StateMap, today: Day): Milestone | null {
  let best: Milestone | null = null;
  for (const p of patternLevels(problems, progress, today)) {
    if (p.level !== 1) continue;
    const needed = Math.ceil(p.total * 0.4) - p.ready;
    if (needed <= 0 || (best && needed >= best.needed)) continue;
    // 這個題型裡靠提示做過的題目（小芽）：重寫出來就算，最容易達成
    const sprouts = problems.filter((q) => q.pattern === p.pattern && progress.get(q.id) && progress.get(q.id)!.lastRating !== 'solo').length;
    best = { kind: 'pattern', pattern: p.pattern, needed, level: 2, sprouts };
  }
  if (best) return best;
  const { ready, total } = readiness(problems, progress, today);
  if (total === 0 || ready >= total) return null;
  const next = Math.min(100, (Math.floor(percent(ready, total) / 5) + 1) * 5);
  return { kind: 'readiness', needed: Math.max(1, Math.ceil((next * total) / 100) - ready), percent: next };
}

/**
 * 同一題的時間進步：第一次花了多久、之前自己解出最快多久、這次多久（分鐘）。
 * attempts 是這一題的所有紀錄，最後一筆是剛做完的那次
 */
export interface Pace {
  first?: number;
  previousBest?: number;
  now?: number;
}

export function paceOf(attempts: readonly AttemptLike[]): Pace {
  const sorted = attempts.filter((a) => a.mode !== 'import').sort((a, b) => a.at.localeCompare(b.at));
  const latest = sorted[sorted.length - 1];
  const earlier = sorted.slice(0, -1);
  const soloTimes = earlier.filter((a) => a.rating === 'solo' && a.minutes).map((a) => a.minutes!);
  return {
    first: earlier.find((a) => a.minutes)?.minutes,
    previousBest: soloTimes.length > 0 ? Math.min(...soloTimes) : undefined,
    now: latest?.minutes,
  };
}

/**
 * 今天的進度。打卡（做 1 題或一回合卡片，連續天數就延續）和今天的任務（新題、複習）分開：
 * 只做了一回合卡片時，連續天數保住了，但新題和複習還沒做，不能說「今天都完成了」
 */
export interface TodayTasks {
  checkedIn: boolean;
  newDone: number;
  newGoal: number;
  reviewDone: number;
  reviewGoal: number;
}

export type TodayStatus = 'todo' | 'checkedIn' | 'allDone';

export function todayStatus(tasks: TodayTasks): TodayStatus {
  if (!tasks.checkedIn) return 'todo';
  return tasks.newDone >= tasks.newGoal && tasks.reviewDone >= tasks.reviewGoal ? 'allDone' : 'checkedIn';
}

/** 今天頁的「下一步」：打開 App 第一眼就知道現在做什麼，按一下就開始 */
export type NextStep =
  | { kind: 'review'; count: number }
  | { kind: 'new'; problem: { id: number; title: string } }
  | { kind: 'cards' };

/**
 * 先複習到期的（快忘了的先救），再做今天的第一題新題；兩樣都做完、今天還沒做卡片，就做一回合卡片。
 * 都做完了是 null，不再催
 */
export function nextStep({
  due,
  newProblems,
  cardsToday,
}: {
  due: number;
  newProblems: readonly { id: number; title: string }[];
  cardsToday: number;
}): NextStep | null {
  if (due > 0) return { kind: 'review', count: due };
  const first = newProblems[0];
  if (first) return { kind: 'new', problem: { id: first.id, title: first.title } };
  return cardsToday === 0 ? { kind: 'cards' } : null;
}

/** 「講一次就已熟練」最多列幾題：太多就變成另一份待辦清單 */
export const ONE_EXPLANATION_LIMIT = 3;

type MasteryCandidate = StageInput & Pick<ReviewState, 'due'> & Partial<Pick<ReviewState, 'stability'>>;

/**
 * 記得住、只差講清楚一次就「已熟練」的題（階段是 remembered：從來沒講過，或最近一次沒講清楚）。
 * 到期的不列（複習頁的「現在講一次」會帶到），今天已經講過的也不列（講清楚了就升級，沒講清楚今天不再催）。
 * 記得最牢的（穩定度高）先列，一樣的照題號
 */
export function oneExplanationAway<P extends { id: number }>(
  problems: readonly P[],
  progress: ReadonlyMap<number, MasteryCandidate>,
  today: Day,
  explainedToday: ReadonlySet<number>,
  limit = ONE_EXPLANATION_LIMIT,
): P[] {
  return problems
    .flatMap((problem) => {
      const state = progress.get(problem.id);
      if (!state || stageOf(state) !== 'remembered' || state.due <= today || explainedToday.has(problem.id)) return [];
      return [{ problem, stability: state.stability ?? state.interval }];
    })
    .sort((a, b) => b.stability - a.stability || a.problem.id - b.problem.id)
    .slice(0, limit)
    .map(({ problem }) => problem);
}
