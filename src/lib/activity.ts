import { CARDS_PER_PORTION, streakState, type PendingMakeUp } from '../../shared/streak';
import type { Rating } from './srs';
import type { Day } from './dates';
import { practicePortions } from './stats';

// 某一天練了什麼，分成寫程式、只回想、微複習、開口練習。給 To-Do 讀的 API 用（server/src/personalApi/）；
// 「有沒有打卡」跟今天頁、連續天數用同一套份數（practicePortions → shared/streak.ts）。
// 標記以前刷過的題（mode 是 import）不算練習，另外數。

interface AttemptLike {
  problemId: number;
  day: Day;
  mode: string;
  rating: Rating;
  recalled?: true;
}

interface MockLike {
  day: Day;
  kind: 'full' | 'explain';
}

export interface DayActivity {
  /** 這天有打卡：份數大於 0（題目、卡片、行為面試的開口練習都算，跟連續天數一樣） */
  practiced: boolean;
  /** 這天的份數（shared/streak.ts 的 dayPortions） */
  portions: number;
  /** 這天真的寫了程式：練習、複習、完整模擬（不含只回想和標記） */
  codingPracticed: boolean;
  coding: {
    /** 寫了幾題（同一題寫兩次算一題） */
    problems: number;
    /** 寫了幾次 */
    attempts: number;
    /** 每一次的結果：自己解出、看了提示、看了解答、還不懂 */
    solo: number;
    hint: number;
    solution: number;
    notYet: number;
  };
  /** 在複習頁只回想、沒寫程式的次數 */
  recalled: number;
  cards: {
    /** 微複習答了幾張 */
    reviews: number;
    /** 滿幾回合（一回合 CARDS_PER_PORTION 張） */
    rounds: number;
  };
  speaking: {
    /** 講解練習（講一題的解法） */
    explanations: number;
    /** 完整的模擬面試 */
    mockInterviews: number;
    /** 行為面試的開口練習 */
    behavioral: number;
  };
  /** 標記以前刷過的題數：不算練習 */
  imported: number;
}

const RATING_FIELD: Record<Rating, 'solo' | 'hint' | 'solution' | 'notYet'> = {
  solo: 'solo',
  hint: 'hint',
  solution: 'solution',
  fail: 'notYet',
};

/** 真的寫了程式的紀錄：不是標記、不是只回想（mode 是 explain 的舊紀錄是講解，也不算） */
export function isCodingAttempt(attempt: Pick<AttemptLike, 'mode' | 'recalled'>): boolean {
  return attempt.mode !== 'import' && attempt.mode !== 'explain' && !attempt.recalled;
}

export function activityOn(
  day: Day,
  records: {
    attempts: readonly AttemptLike[];
    cardReviews: readonly { day: Day }[];
    rehearsals: readonly { day: Day }[];
    mocks: readonly MockLike[];
  },
): DayActivity {
  const attempts = records.attempts.filter((a) => a.day === day);
  const coding = attempts.filter(isCodingAttempt);
  const outcomes = { solo: 0, hint: 0, solution: 0, notYet: 0 };
  for (const a of coding) outcomes[RATING_FIELD[a.rating]] += 1;
  const cards = records.cardReviews.filter((c) => c.day === day).length;
  const mocks = records.mocks.filter((m) => m.day === day);
  const portions =
    practicePortions(
      attempts,
      records.cardReviews.filter((c) => c.day === day),
      records.rehearsals.filter((r) => r.day === day),
    ).get(day) ?? 0;
  return {
    practiced: portions > 0,
    portions,
    codingPracticed: coding.length > 0,
    coding: { problems: new Set(coding.map((a) => a.problemId)).size, attempts: coding.length, ...outcomes },
    recalled: attempts.filter((a) => a.recalled && a.mode !== 'import').length,
    cards: { reviews: cards, rounds: Math.floor(cards / CARDS_PER_PORTION) },
    speaking: {
      explanations: mocks.filter((m) => m.kind === 'explain').length,
      mockInterviews: mocks.filter((m) => m.kind === 'full').length,
      behavioral: records.rehearsals.filter((r) => r.day === day).length,
    },
    imported: attempts.filter((a) => a.mode === 'import').length,
  };
}

export interface StreakSummary {
  /** 連續練習的天數；今天還沒練時算到昨天 */
  days: number;
  /** 現在存著幾次保護 */
  freezes: number;
  /** 保護用完、還在補簽期限內的日子 */
  pendingMakeUps: PendingMakeUp[];
}

/** 連續天數，跟今天頁一樣從每天的份數算（shared/streak.ts） */
export function streakOn(
  day: Day,
  records: { attempts: readonly AttemptLike[]; cardReviews: readonly { day: Day }[]; rehearsals: readonly { day: Day }[] },
): StreakSummary {
  const state = streakState(practicePortions(records.attempts, records.cardReviews, records.rehearsals), day);
  return { days: state.streak, freezes: state.freezes, pendingMakeUps: state.pending };
}
