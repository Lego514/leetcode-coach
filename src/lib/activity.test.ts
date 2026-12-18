import { describe, expect, it } from 'vitest';
import { activityOn, isCodingAttempt, streakOn } from './activity';

const DAY = '2026-09-16';
const attempt = (problemId: number, extra: Record<string, unknown> = {}) =>
  ({ problemId, day: DAY, mode: 'practice', rating: 'solo', ...extra }) as const;
const none = { attempts: [], cardReviews: [], rehearsals: [], mocks: [] };

describe('what counts as coding', () => {
  it('leaves out marked old problems, recall-only reviews and old explain records', () => {
    expect(isCodingAttempt({ mode: 'practice' })).toBe(true);
    expect(isCodingAttempt({ mode: 'review' })).toBe(true);
    expect(isCodingAttempt({ mode: 'mock' })).toBe(true);
    expect(isCodingAttempt({ mode: 'review', recalled: true })).toBe(false);
    expect(isCodingAttempt({ mode: 'import' })).toBe(false);
    expect(isCodingAttempt({ mode: 'explain' })).toBe(false);
  });
});

describe('one day of practice', () => {
  it('is empty on a day with nothing', () => {
    expect(activityOn(DAY, none)).toEqual({
      practiced: false,
      portions: 0,
      codingPracticed: false,
      coding: { problems: 0, attempts: 0, solo: 0, hint: 0, solution: 0, notYet: 0 },
      recalled: 0,
      cards: { reviews: 0, rounds: 0 },
      speaking: { explanations: 0, mockInterviews: 0, behavioral: 0 },
      imported: 0,
    });
  });

  it('does not check in a day where you only marked old problems', () => {
    const day = activityOn(DAY, { ...none, attempts: [attempt(1, { mode: 'import' }), attempt(2, { mode: 'import' })] });
    expect(day).toMatchObject({ practiced: false, portions: 0, codingPracticed: false, imported: 2 });
  });

  it('checks in with recall alone, without counting it as coding', () => {
    const day = activityOn(DAY, { ...none, attempts: [attempt(1, { mode: 'review', recalled: true })] });
    expect(day).toMatchObject({ practiced: true, portions: 1, codingPracticed: false, recalled: 1 });
  });

  it('checks in with any flashcards, like the streak, and counts full rounds', () => {
    const cards = (n: number) => Array.from({ length: n }, () => ({ day: DAY }));
    expect(activityOn(DAY, { ...none, cardReviews: cards(4) })).toMatchObject({ practiced: true, portions: 1, cards: { reviews: 4, rounds: 0 } });
    expect(activityOn(DAY, { ...none, cardReviews: cards(10) })).toMatchObject({ practiced: true, portions: 2, cards: { reviews: 10, rounds: 2 } });
  });

  it('counts an explanation as speaking practice but not as a portion, like the streak does', () => {
    const day = activityOn(DAY, { ...none, mocks: [{ day: DAY, kind: 'explain' }] });
    expect(day).toMatchObject({ practiced: false, speaking: { explanations: 1, mockInterviews: 0, behavioral: 0 } });
    const behavioral = activityOn(DAY, { ...none, rehearsals: [{ day: DAY }] });
    expect(behavioral).toMatchObject({ practiced: true, portions: 1, speaking: { behavioral: 1 } });
  });

  it('counts each outcome, and one problem written twice as one problem', () => {
    const day = activityOn(DAY, {
      ...none,
      attempts: [
        attempt(1, { rating: 'hint' }),
        attempt(1, { rating: 'solo' }),
        attempt(2, { rating: 'solution' }),
        attempt(3, { rating: 'fail' }),
        // 別天的不算
        { ...attempt(4), day: '2026-09-15' },
      ],
    });
    expect(day.coding).toEqual({ problems: 3, attempts: 4, solo: 1, hint: 1, solution: 1, notYet: 1 });
    expect(day.portions).toBe(3);
  });
});

describe('the streak', () => {
  it('counts back from yesterday when today has nothing yet, and ignores marked problems', () => {
    const days = ['2026-09-13', '2026-09-14', '2026-09-15'];
    const records = {
      attempts: [...days.map((day) => ({ ...attempt(1), day })), { ...attempt(2, { mode: 'import' }), day: '2026-09-16' }],
      cardReviews: [],
      rehearsals: [],
    };
    expect(streakOn(DAY, records).days).toBe(3);
    expect(streakOn(DAY, { ...records, attempts: [...records.attempts, attempt(3)] }).days).toBe(4);
  });
});
