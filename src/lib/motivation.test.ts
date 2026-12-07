import { describe, expect, it } from 'vitest';
import { dayPortions, MAKE_UP_LIMIT, streakState } from '../../shared/streak';
import type { Problem } from '../data/problems';
import { addDays } from './dates';
import { conqueredNow, conquests, isReady, nextMilestone, nextStep, oneExplanationAway, paceOf, todayStatus, patternLevels, progressBefore, readiness, weekSummary, winsFor } from './motivation';
import { schedule, type Rating } from './srs';
import { ROUND_SIZE } from './cards';

const run = (start: string, n: number) => Array.from({ length: n }, (_, i) => addDays(start, i));
/** 每天練一份；同一天寫兩次就是兩份 */
const perDay = (days: readonly string[]) => {
  const portions = new Map<string, number>();
  for (const day of days) portions.set(day, (portions.get(day) ?? 0) + 1);
  return portions;
};

describe('streakState', () => {
  it('earns a shield every day you practice and uses it on a missed day', () => {
    expect(streakState(perDay(['2026-10-01']), '2026-10-01')).toMatchObject({ streak: 1, freezes: 1, practicedToday: true, frozen: [] });
    // 10/2 沒練，10/3 回來：保護用掉，連續天數不斷（沒練的那天不算進天數）；10/3 練了又存一次
    expect(streakState(perDay(['2026-10-01', '2026-10-03']), '2026-10-03')).toMatchObject({ streak: 2, freezes: 1, frozen: ['2026-10-02'] });
  });

  it('breaks once a missed day has no shield and its make-up window has passed, and does not count today until you practice', () => {
    // 練一天只存一次：10/2 用掉，10/3 沒有保護，等到 10/6 還沒多做一份就斷了
    expect(streakState(perDay(['2026-10-01']), '2026-10-07')).toMatchObject({ streak: 0, freezes: 0, frozen: ['2026-10-02'], pending: [] });
    expect(streakState(perDay(run('2026-10-01', 3)), '2026-10-04')).toMatchObject({ streak: 3, freezes: 2, practicedToday: false });
  });

  it('keeps at most two shields, and each covers one missed day', () => {
    const days = run('2026-09-01', 21);
    expect(streakState(perDay(days), '2026-09-21')).toMatchObject({ streak: 21, freezes: 2 });
    // 連續漏兩天用掉兩次
    expect(streakState(perDay([...days, '2026-09-24']), '2026-09-24')).toMatchObject({ streak: 22, frozen: ['2026-09-22', '2026-09-23'] });
    // 第三天沒練、保護用完：過了補簽期限就斷，之後重新開始，那天練習又存一次
    expect(streakState(perDay([...days, '2026-09-28']), '2026-09-28')).toMatchObject({ streak: 1, freezes: 1, madeUp: [], pending: [] });
  });
});

describe('make-up days (補簽)', () => {
  const days = run('2026-09-01', 21);

  it('waits while a missed day can still be made up, telling you by when', () => {
    // 9/22、9/23 用掉保護，9/24 沒有保護：9/27 以前多做一份就能補上，先不算斷
    const state = streakState(perDay([...days, '2026-09-25']), '2026-09-25');
    expect(state).toMatchObject({ streak: 22, frozen: ['2026-09-22', '2026-09-23'], madeUp: [], pending: [{ day: '2026-09-24', deadline: '2026-09-27' }] });
    // 今天還沒練也一樣在等
    expect(streakState(perDay(days.concat()), '2026-09-25').pending).toEqual([{ day: '2026-09-24', deadline: '2026-09-27' }]);
  });

  it('makes up a missed day with an extra portion done within three days, without counting it', () => {
    // 9/25 練了兩份：一份是 9/25 自己的，一份補 9/24
    const today = streakState(perDay([...days, '2026-09-25', '2026-09-25']), '2026-09-25');
    expect(today).toMatchObject({ streak: 22, madeUp: ['2026-09-24'], pending: [] });
    // 9/27 才多做也來得及；9/28 就太晚了
    expect(streakState(perDay([...days, '2026-09-27', '2026-09-27']), '2026-09-27')).toMatchObject({ streak: 22, madeUp: ['2026-09-24'] });
    expect(streakState(perDay([...days, '2026-09-28', '2026-09-28']), '2026-09-28')).toMatchObject({ streak: 1, madeUp: [] });
  });

  it('uses shields first, so extra work is only spent when the shields are gone', () => {
    const state = streakState(perDay(['2026-10-01', '2026-10-01', '2026-10-03', '2026-10-03']), '2026-10-03');
    expect(state).toMatchObject({ streak: 2, frozen: ['2026-10-02'], madeUp: [] });
  });

  it('needs one extra portion for each missed day', () => {
    // 練了 9/1–9/21，9/22–9/23 用保護，9/24、9/25 都沒練：9/26 要做三份才補得上兩天
    const two = streakState(perDay([...days, '2026-09-26', '2026-09-26']), '2026-09-26');
    expect(two).toMatchObject({ madeUp: ['2026-09-24'], pending: [{ day: '2026-09-25', deadline: '2026-09-28' }] });
    const three = streakState(perDay([...days, '2026-09-26', '2026-09-26', '2026-09-26']), '2026-09-26');
    expect(three).toMatchObject({ streak: 22, madeUp: ['2026-09-24', '2026-09-25'], pending: [] });
  });

  // 每三天一輪：練一天做兩份、漏兩天。漏的第一天用前一天存的保護，第二天靠下一輪多做的一份補簽
  const everyThirdDay = (rounds: number) => run('2026-09-01', rounds * 3).filter((_, i) => i % 3 === 0).flatMap((day) => [day, day]);

  it(`allows at most ${MAKE_UP_LIMIT} make-up days in any 30 days`, () => {
    const state = streakState(perDay(everyThirdDay(12)), '2026-10-05');
    // 9/12 是 30 天裡的第四次：斷掉；到 10/3 時 9/3 已經超過 30 天，又能補了
    expect(state.madeUp).toEqual(['2026-09-03', '2026-09-06', '2026-09-09', '2026-10-03']);
    // 9/30 也因為上限斷過，10/1 重新開始：10/1、10/4 兩天
    expect(state.streak).toBe(2);
  });

  it('drops a waiting make-up once the streak breaks anyway', () => {
    // 9/3、9/6 補簽了；9/9 還在等（期限 9/12），但 9/10 也沒練、已經到上限：斷了，9/9 也不用等了
    expect(streakState(perDay(everyThirdDay(3)), '2026-09-11')).toMatchObject({ streak: 0, madeUp: ['2026-09-03', '2026-09-06'], pending: [] });
    // 9/10 還沒過完（今天）的話，9/9 照樣在等
    expect(streakState(perDay(everyThirdDay(3)), '2026-09-10').pending).toEqual([{ day: '2026-09-09', deadline: '2026-09-12' }]);
  });
});

describe('dayPortions', () => {
  it('counts a problem, a round of cards, or a rehearsal as one portion each', () => {
    expect(dayPortions({ problems: 0, cards: 0, rehearsals: 0 })).toBe(0);
    expect(dayPortions({ problems: 2, cards: ROUND_SIZE * 2, rehearsals: 1 })).toBe(5);
    // 練一點點也算當天有打卡
    expect(dayPortions({ problems: 0, cards: 3, rehearsals: 0 })).toBe(1);
    expect(dayPortions({ problems: 1, cards: 3, rehearsals: 0 })).toBe(1);
  });
});

const problem = (id: number, pattern: Problem['pattern'], difficulty: Problem['difficulty'] = 'Medium'): Problem => ({
  id,
  slug: `p-${id}`,
  title: `Problem ${id}`,
  difficulty,
  pattern,
  premium: false,
  custom: false,
});

/** 照順序做幾次之後的排程 */
function stateAfter(steps: [Rating, string][]) {
  let state: ReturnType<typeof schedule> | undefined;
  for (const [rating, day] of steps) state = schedule(state, rating, day);
  return { ...state!, lastRating: steps[steps.length - 1][0] };
}

describe('readiness', () => {
  const today = '2026-10-21';
  it('counts a problem only when solved alone last time and still remembered', () => {
    expect(isReady(undefined, today)).toBe(false);
    expect(isReady(stateAfter([['hint', '2026-10-20']]), today)).toBe(false);
    expect(isReady(stateAfter([['solo', '2026-10-20']]), today)).toBe(true);
    // 很久以前自己解出，現在大概忘了
    expect(isReady(stateAfter([['solo', '2026-06-01']]), today)).toBe(false);
  });

  it('splits by difficulty', () => {
    const problems = [problem(1, 'arrays', 'Easy'), problem(2, 'arrays'), problem(3, 'two-pointers')];
    const progress = new Map([
      [1, stateAfter([['solo', '2026-10-20']])],
      [2, stateAfter([['hint', '2026-10-20']])],
    ]);
    // 做過兩題，其中自己解出的那題才算會了
    expect(readiness(problems, progress, today)).toEqual({
      ready: 1,
      started: 2,
      total: 3,
      byDifficulty: [
        { difficulty: 'Easy', ready: 1, started: 1, total: 1 },
        { difficulty: 'Medium', ready: 0, started: 1, total: 2 },
        { difficulty: 'Hard', ready: 0, started: 0, total: 0 },
      ],
    });
  });
});

describe('patternLevels and wins', () => {
  const today = '2026-10-21';
  const list = [problem(1, 'binary-search'), problem(2, 'binary-search'), problem(3, 'binary-search'), problem(4, 'stack')];

  it('levels a pattern up as more of its problems are solvable now', () => {
    const levels = (progress: Map<number, ReturnType<typeof stateAfter>>) =>
      patternLevels(list, progress, today).map((p) => `${p.pattern}:${p.level}`);
    expect(levels(new Map())).toEqual(['stack:0', 'binary-search:0']);
    expect(levels(new Map([[1, stateAfter([['hint', '2026-10-20']])]]))).toEqual(['stack:0', 'binary-search:1']);
    // 3 題裡 2 題現在會（四成以上）
    const two = new Map([
      [1, stateAfter([['solo', '2026-10-20']])],
      [2, stateAfter([['solo', '2026-10-20']])],
    ]);
    expect(levels(two)).toEqual(['stack:0', 'binary-search:2']);
    // 精通要八成，而且隔一週以上複習過
    const settled = stateAfter([
      ['solo', '2026-09-01'],
      ['solo', '2026-09-05'],
      ['solo', '2026-09-20'],
      ['solo', '2026-10-20'],
    ]);
    expect(levels(new Map([1, 2, 3].map((id) => [id, settled])))).toEqual(['stack:0', 'binary-search:3']);
  });

  it('celebrates reaching a new level', () => {
    const before = new Map([
      [1, stateAfter([['solo', '2026-10-20']])],
      [2, stateAfter([['hint', '2026-10-19']])],
    ]);
    const after = new Map(before).set(2, stateAfter([['hint', '2026-10-19'], ['solo', today]]));
    expect(winsFor(list[1], list, before, after, today)).toEqual([{ kind: 'levelUp', pattern: 'binary-search', level: 2 }]);
    // 只到「練習中」不慶祝
    expect(winsFor(list[3], list, new Map(), new Map([[4, stateAfter([['hint', today]])]]), today)).toEqual([]);
  });
});

describe('weekly recap', () => {
  const attempt = (problemId: number, day: string, rating: Rating, extra: { mode?: string; minutes?: number; recalled?: boolean } = {}) => ({
    problemId,
    day,
    at: `${day}T10:00:00.000Z`,
    rating,
    mode: 'practice',
    ...extra,
  });
  const attempts = [
    attempt(1, '2026-10-06', 'hint', { minutes: 30 }),
    attempt(2, '2026-10-07', 'solo', { minutes: 20 }),
    attempt(1, '2026-10-13', 'solo', { mode: 'review', minutes: 15 }),
    attempt(3, '2026-10-14', 'solo', { mode: 'import' }),
  ];

  it('finds problems solved alone after needing help', () => {
    expect(conquests(attempts)).toEqual([{ problemId: 1, day: '2026-10-13', at: '2026-10-13T10:00:00.000Z', from: 'hint' }]);
  });

  it('only counts writing it yourself as conquering, not recalling it on the review page', () => {
    const recalled = [attempt(1, '2026-10-06', 'hint'), attempt(1, '2026-10-08', 'solo', { mode: 'review', recalled: true })];
    expect(conquests(recalled)).toEqual([]);
    expect(conqueredNow(recalled)).toBeUndefined();
    // 回想不蓋掉上次寫的結果：之後真的自己寫出來，照樣是從「看了提示」征服
    const written = [...recalled, attempt(1, '2026-10-10', 'solo', { mode: 'review' })];
    expect(conqueredNow(written)).toBe('hint');
    expect(conquests(written)).toHaveLength(1);
    // 只有最新的一次才算「現在征服」
    expect(conqueredNow([...written, attempt(1, '2026-10-12', 'solo')])).toBeUndefined();
    expect(conqueredNow([])).toBeUndefined();
  });

  it('sums a week, counting flashcard days as practice and leaving out bulk-marked problems', () => {
    expect(weekSummary(attempts, ['2026-10-08'], '2026-10-06')).toEqual({
      days: 3,
      sessions: 2,
      newProblems: 2,
      conquered: 0,
      solo: 1,
      minutes: 50,
    });
    expect(weekSummary(attempts, [], '2026-10-13')).toMatchObject({ days: 1, sessions: 1, newProblems: 0, conquered: 1, solo: 1 });
  });

  it('rebuilds the schedule as of an earlier day', () => {
    const before = progressBefore(attempts, '2026-10-13', 0.9);
    expect([...before.keys()]).toEqual([1, 2]);
    expect(before.get(1)?.lastRating).toBe('hint');
  });
});

describe('next milestone', () => {
  const today = '2026-10-21';
  const list = [problem(1, 'stack'), problem(2, 'stack'), problem(3, 'stack'), problem(4, 'stack'), problem(5, 'stack'), problem(6, 'binary-search')];

  it('points at the started pattern closest to “Got it”, counting sprouts you can rewrite', () => {
    const progress = new Map([
      [1, stateAfter([['solo', '2026-10-20']])],
      [2, stateAfter([['hint', '2026-10-20']])],
    ]);
    // 5 題要 2 題現在會，還差 1 題；有 1 題小芽
    expect(nextMilestone(list, progress, today)).toEqual({ kind: 'pattern', pattern: 'stack', needed: 1, level: 2, sprouts: 1 });
  });

  it('falls back to the next 5% of readiness', () => {
    expect(nextMilestone(list, new Map(), today)).toEqual({ kind: 'readiness', needed: 1, percent: 5 });
    const all = new Map(list.map((p) => [p.id, stateAfter([['solo', '2026-10-20']])]));
    expect(nextMilestone(list, all, today)).toBeNull();
  });
});

describe('pace', () => {
  const at = (day: string, rating: Rating, minutes?: number) => ({ problemId: 1, day, at: `${day}T10:00:00.000Z`, rating, mode: 'practice', minutes });

  it('compares the latest try with the first one and the best solo time before it', () => {
    expect(paceOf([at('2026-10-01', 'hint', 42), at('2026-10-05', 'solo', 25), at('2026-10-20', 'solo', 18)])).toEqual({
      first: 42,
      previousBest: 25,
      now: 18,
    });
    expect(paceOf([at('2026-10-01', 'hint')])).toEqual({ first: undefined, previousBest: undefined, now: undefined });
  });
});

describe('today status', () => {
  const tasks = { newDone: 0, newGoal: 3, reviewDone: 0, reviewGoal: 6 };

  it('keeps checking in separate from finishing today’s new problems and reviews', () => {
    expect(todayStatus({ ...tasks, checkedIn: false })).toBe('todo');
    // 只做了一回合卡片
    expect(todayStatus({ ...tasks, checkedIn: true })).toBe('checkedIn');
    expect(todayStatus({ ...tasks, newDone: 3, checkedIn: true })).toBe('checkedIn');
    expect(todayStatus({ newDone: 3, newGoal: 3, reviewDone: 6, reviewGoal: 6, checkedIn: true })).toBe('allDone');
    // 沒有新題、沒有複習的日子，打卡就算完成
    expect(todayStatus({ newDone: 0, newGoal: 0, reviewDone: 0, reviewGoal: 0, checkedIn: true })).toBe('allDone');
  });
});

describe('next step on Today', () => {
  const twoSum = { id: 1, title: 'Two Sum' };
  const validAnagram = { id: 242, title: 'Valid Anagram' };

  it('reviews what’s due before starting new problems, since reviews are what you’re about to forget', () => {
    expect(nextStep({ due: 4, newProblems: [twoSum], cardsToday: 0 })).toEqual({ kind: 'review', count: 4 });
  });

  it('starts the first new problem once reviews are done', () => {
    expect(nextStep({ due: 0, newProblems: [twoSum, validAnagram], cardsToday: 0 })).toEqual({ kind: 'new', problem: twoSum });
  });

  it('offers a round of flashcards when new problems and reviews are done, and nothing after that', () => {
    expect(nextStep({ due: 0, newProblems: [], cardsToday: 0 })).toEqual({ kind: 'cards' });
    expect(nextStep({ due: 0, newProblems: [], cardsToday: 5 })).toBeNull();
  });
});

describe('one explanation from mastered', () => {
  const today = '2026-12-06';
  const later = '2027-01-20';
  const problems = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => ({ id }));
  const remembered = (stability: number, due = later) => ({ interval: 40, stability, due, explained: false });

  it('lists remembered problems that are not due yet, the most stable first, at most three', () => {
    const progress = new Map([
      [1, remembered(45)],
      [2, remembered(90)],
      [3, remembered(60)],
      [4, remembered(60)],
    ]);
    expect(oneExplanationAway(problems, progress, today, new Set()).map((p) => p.id)).toEqual([2, 3, 4]);
    expect(oneExplanationAway(problems, progress, today, new Set(), 10).map((p) => p.id)).toEqual([2, 3, 4, 1]);
  });

  it('skips problems that are due, already mastered, still short-term, or explained today', () => {
    const progress = new Map([
      [1, remembered(50, today)],
      [2, { ...remembered(80), explained: true }],
      [3, { interval: 12, stability: 12, due: later, explained: false }],
      [4, remembered(70)],
      [5, remembered(65)],
    ]);
    expect(oneExplanationAway(problems, progress, today, new Set([4])).map((p) => p.id)).toEqual([5]);
    expect(oneExplanationAway(problems, new Map(), today, new Set())).toEqual([]);
  });
});
