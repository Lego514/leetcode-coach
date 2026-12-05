// 連續天數、「連續天數保護」和補簽：前後端共用（今天頁、進度頁、每日提醒的文字）。
// 都從練習紀錄算出來，不另外存，換裝置或收到同步的紀錄時自然一致。

/** 最多存幾次保護 */
export const MAX_FREEZES = 2;
/** 保護用完時，漏掉的一天可以在之後幾天內多做一份補回來（補簽） */
export const MAKE_UP_DAYS = 3;
/** 任何連續 MAKE_UP_PERIOD 天裡，最多補簽幾天：忙的一週接得上，但不能靠隔幾天做一大堆撐住連續天數 */
export const MAKE_UP_LIMIT = 3;
export const MAKE_UP_PERIOD = 30;
/** 幾張卡片算一份：一回合（src/lib/cards.ts 的 ROUND_SIZE） */
export const CARDS_PER_PORTION = 5;

/** 一天裡練了什麼：題目（不同題）、微複習卡片、開口練習 */
export interface DayCounts {
  problems: number;
  cards: number;
  rehearsals: number;
}

/**
 * 一天練了幾份：一題、一回合卡片或一次開口練習各算一份。
 * 有練一點點（例如不到一回合的卡片）也算一份，那天就有打卡；多出來的份數可以補簽之前漏掉的日子
 */
export function dayPortions({ problems, cards, rehearsals }: DayCounts): number {
  if (problems + cards + rehearsals <= 0) return 0;
  return Math.max(1, problems + Math.floor(cards / CARDS_PER_PORTION) + rehearsals);
}

/** 每天練了幾份（日子 → 份數） */
export type Portions = ReadonlyMap<string, number>;

export interface PendingMakeUp {
  /** 漏掉的那天 */
  day: string;
  /** 最晚這天以前要多做一份 */
  deadline: string;
}

export interface StreakState {
  /** 連續練習的天數；用了保護和補簽的日子不算進天數，但不會中斷 */
  streak: number;
  /** 現在存著幾次保護 */
  freezes: number;
  /** 今天練了沒 */
  practicedToday: boolean;
  /** 用掉保護的日子，由舊到新 */
  frozen: string[];
  /** 補簽補上的日子（之後多做的一份補回來的），由舊到新 */
  madeUp: string[];
  /** 保護用完、還在補簽期限內的日子：先不算斷，期限前多做一份就補上，過了期限才斷 */
  pending: PendingMakeUp[];
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * 從第一天練習開始往後走：每練習一天存一次保護（最多存 MAX_FREEZES 次）；
 * 沒練的日子先用保護，保護用完了就看之後 MAKE_UP_DAYS 天內有沒有多做的一份（補簽，有次數上限），
 * 還在期限內就先等，都沒有才歸零。
 * 今天還沒練不算漏掉，所以早上打開不會先扣保護或歸零
 */
export function streakState(portions: Portions, today: string): StreakState {
  // 每天多出來的份數（第一份是那天自己的），補簽從這裡扣
  const spare = new Map<string, number>();
  for (const [day, count] of portions) if (day <= today && count > 0) spare.set(day, count - 1);

  let streak = 0;
  let freezes = 0;
  const frozen: string[] = [];
  const madeUp: string[] = [];
  let pending: PendingMakeUp[] = [];
  const practice = () => {
    streak += 1;
    freezes = Math.min(MAX_FREEZES, freezes + 1);
  };
  const breakStreak = () => {
    streak = 0;
    // 斷了的話，前面等著補簽的日子也沒有意義了
    pending = [];
  };
  // 這天之前的 MAKE_UP_PERIOD 天裡，已經補簽或等著補簽的天數
  const makeUpsBefore = (day: string) => {
    const from = addDays(day, -(MAKE_UP_PERIOD - 1));
    return [...madeUp, ...pending.map((p) => p.day)].filter((d) => d >= from).length;
  };
  // 之後 MAKE_UP_DAYS 天內（不超過今天）最早多做的一份
  const takeSpare = (day: string) => {
    for (let n = 1; n <= MAKE_UP_DAYS; n += 1) {
      const later = addDays(day, n);
      if (later > today) return false;
      const left = spare.get(later) ?? 0;
      if (left > 0) {
        spare.set(later, left - 1);
        return true;
      }
    }
    return false;
  };

  const first = [...spare.keys()].sort()[0];
  if (first !== undefined) {
    for (let day = first; day < today; day = addDays(day, 1)) {
      if (spare.has(day)) practice();
      else if (streak === 0) continue;
      else if (freezes > 0) {
        freezes -= 1;
        frozen.push(day);
      } else if (makeUpsBefore(day) >= MAKE_UP_LIMIT) breakStreak();
      else if (takeSpare(day)) madeUp.push(day);
      else if (addDays(day, MAKE_UP_DAYS) >= today) pending.push({ day, deadline: addDays(day, MAKE_UP_DAYS) });
      else breakStreak();
    }
  }
  const practicedToday = spare.has(today);
  if (practicedToday) practice();
  return { streak, freezes, practicedToday, frozen, madeUp, pending };
}
