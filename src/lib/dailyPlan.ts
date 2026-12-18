import type { PatternId } from '../data/patterns';
import { BUILTIN_PROBLEMS, type Problem } from '../data/problems';
import type { AttemptRecord, ProgressRecord, SettingsRecord } from '../store/db';
import { groupByProblem, progressFromAttempts, retentionOf, targetMinutesOf } from '../store/progress';
import { buildCatalog, inNewOrder, newOrderOf, problemsInList, skipPremium, type Catalog } from './catalog';
import { adaptDifficulty, pickNewProblems, STRUGGLE_DAYS, stricterCap, strugglingPatterns, type NewPick } from './daily';
import { addDays, diffDays, type Day } from './dates';
import { DEFAULT_SETTINGS } from './defaultSettings';
import { explanationsByProblem, type MockLike } from './explainProgress';
import { planSprint, type SprintDay, type SprintPlan, type SprintSettings } from './sprint';
import { capDue, dueProblems, newProblemsStartedOn, problemsStartedOn, reviewsDoneOn } from './stats';
import { STUCK_SPRINT_DAYS, stuckPatterns } from './stuck';

// 今天的計畫：要複習哪幾題、今天的新題、衝刺。今天頁、複習頁和給 To-Do 讀的 API（server/src/personalApi/）都用這一個函式，
// 兩邊說的題目才會一樣。這裡只能放不碰 React、Dexie、瀏覽器的程式（伺服器直接打包這個檔案，server/test/planImports.test.ts 會檢查）。

/** 講解紀錄：重算排程時要知道哪幾天講得清楚（MockRecord 的一部分） */
export type MockForSchedule = MockLike & { problemId: number };

/**
 * 從練習紀錄重算每一題的複習排程（FSRS）。網頁重算存進 IndexedDB 的（src/store/tracking.ts 的 rebuildAllProgress）
 * 和伺服器算今天的計畫都用這個，目標時間、講解紀錄、目標記憶率的算法才不會分岔
 */
export function buildProgress(input: {
  attempts: readonly AttemptRecord[];
  mocks: readonly MockForSchedule[];
  customProblems: readonly Problem[];
  settings: Pick<SettingsRecord, 'retention'> | undefined;
}): Map<number, ProgressRecord> {
  const retention = retentionOf(input.settings);
  const targets = targetMinutesOf([...BUILTIN_PROBLEMS, ...input.customProblems]);
  const explanations = explanationsByProblem(input.mocks);
  const progress = new Map<number, ProgressRecord>();
  for (const [problemId, attempts] of groupByProblem(input.attempts)) {
    const record = progressFromAttempts(problemId, attempts, retention, targets.get(problemId), explanations.get(problemId));
    if (record) progress.set(problemId, record);
  }
  return progress;
}

export interface SprintState {
  sprint: SprintSettings;
  /** 距離面試幾天；0 是面試當天，負的是已經過了 */
  daysLeft: number;
  plan: SprintPlan;
}

/** 目前的衝刺和照現在的進度算出來的計畫；沒有衝刺是 null */
export function sprintStateOf(input: {
  settings: SettingsRecord;
  today: Day;
  catalog: Catalog;
  progress: ReadonlyMap<number, ProgressRecord>;
  attempts: readonly AttemptRecord[];
  companiesOf: (problemId: number) => readonly string[];
}): SprintState | null {
  const { settings, today, catalog, progress, attempts, companiesOf } = input;
  const { sprint } = settings;
  if (!sprint) return null;
  const started = (id: number) => progress.has(id);
  const plan = planSprint({
    sprint,
    today,
    list: skipPremium(inNewOrder(problemsInList(catalog, settings.activeList), newOrderOf(settings)), settings.skipPremium, started),
    all: skipPremium(catalog.problems, settings.skipPremium, started),
    progress,
    companiesOf,
    startedToday: problemsStartedOn(attempts, today).flatMap((id) => catalog.byId.get(id) ?? []),
    retention: retentionOf(settings),
    stuckPatterns: stuckPatterns(attempts, (id) => catalog.byId.get(id), addDays(today, -STUCK_SPRINT_DAYS)),
  });
  return { sprint, daysLeft: diffDays(today, sprint.date), plan };
}

/** 自動調整難度要跟使用者說的事；沒有要說的是 undefined */
export interface AdaptNote {
  state: 'easier' | 'easierTopUp' | 'ready';
  solo: number;
  total: number;
}

export interface NewProblemPlan {
  /** 目前的清單，照新題的順序（照題型或 Grind 建議的順序），已經跳過 Premium */
  listProblems: Problem[];
  /** 今天還沒做的新題（衝刺時照衝刺的順序） */
  picks: NewPick[];
  /** 今天開始的新題數（不管從哪裡開始的都算） */
  startedToday: number;
  /** 清單裡還沒碰過的題數 */
  untouched: number;
  /** 按「再來一題」還有題可以加 */
  moreAvailable: boolean;
  adapt?: AdaptNote;
  /** 專攻一個題型時，今天排到了那個題型的題（沒排到表示那個題型做完了） */
  focusPicked: boolean;
}

/** 今天的新題。extraToday 是今天按「再來一題」多加的題數（只有今天頁有） */
export function planNewProblems(input: {
  settings: SettingsRecord;
  today: Day;
  catalog: Catalog;
  progress: ReadonlyMap<number, ProgressRecord>;
  attempts: readonly AttemptRecord[];
  sprint: SprintState | null;
  extraToday?: number;
}): NewProblemPlan {
  const { settings, today: day, catalog, progress, attempts, sprint } = input;
  const extraToday = input.extraToday ?? 0;
  /** 衝刺中今天的計畫；面試當天和之後沒有 */
  const sprintDay = sprint && sprint.daysLeft > 0 ? sprint.plan.days[0] : null;
  const newOrder = newOrderOf(settings);
  const listProblems = skipPremium(inNewOrder(problemsInList(catalog, settings.activeList), newOrder), settings.skipPremium, (id) =>
    progress.has(id),
  );
  // 不管是從今天頁、題庫還是「記錄其他題目」開始的新題，都算進每天的目標
  const startedToday = newProblemsStartedOn(attempts, day);
  const newRemaining = Math.max(0, settings.dailyNew + extraToday - startedToday);
  // 最近常卡住的題型，和每個題型最後一次練習的日子（穿插時挑最久沒碰的）
  const struggling = strugglingPatterns(attempts, (id) => catalog.byId.get(id), addDays(day, -STRUGGLE_DAYS), day);
  const lastPracticed = new Map<PatternId, Day>();
  for (const state of progress.values()) {
    const pattern = catalog.byId.get(state.problemId)?.pattern;
    if (pattern && (lastPracticed.get(pattern) ?? '') < state.lastDay) lastPracticed.set(pattern, state.lastDay);
  }
  // 用今天開始時的狀態排今天的新題：今天才第一次練的題目當作還沒做過，做完一題清單才不會整個換掉。
  // 今天標記「以前刷過」的題目不算練習，照樣當作做過
  const practicedFirstToday = new Set(problemsStartedOn(attempts, day));
  // 最近 Medium 常要看提示時，今天少排 Medium（設定可以關）；只會比使用者設的上限更嚴
  const adaptation = adaptDifficulty(attempts, (id) => catalog.byId.get(id), day, settings.dailyNew);
  const adaptive = (settings.adaptiveDifficulty ?? true) && !sprint;
  const adaptiveMedium = adaptive ? stricterCap(settings.maxMedium, adaptation.maxMedium) : settings.maxMedium;
  const dayPlan = pickNewProblems({
    list: listProblems,
    started: (id) => progress.has(id) && !practicedFirstToday.has(id),
    count: settings.dailyNew + extraToday,
    mode: settings.newMode ?? 'mixed',
    focus: settings.focusPattern,
    struggling,
    lastPracticed,
    grindOrder: newOrder === 'grind',
    maxMedium: adaptiveMedium,
    maxHard: adaptive ? stricterCap(settings.maxHard, adaptation.maxHard) : settings.maxHard,
    // Easy 不夠補滿時，Medium 放寬回自己設的上限，題數才不會變少
    relaxedMaxMedium: adaptiveMedium !== settings.maxMedium ? (settings.maxMedium ?? Infinity) : undefined,
  });
  const toppedUp = dayPlan.some((pick) => pick.reason === 'topUp');
  const adapt: AdaptNote | undefined =
    adaptive && adaptation.state === 'easier'
      ? { state: toppedUp ? 'easierTopUp' : 'easier', solo: adaptation.solo, total: adaptation.total }
      : adaptive && adaptation.state === 'ready' && settings.maxMedium !== undefined && settings.maxMedium < settings.dailyNew
        ? { state: 'ready', solo: adaptation.solo, total: adaptation.total }
        : undefined;
  // 衝刺時照衝刺的順序（公司題、還沒碰過的題型優先），數量照每天的時間
  const picks: NewPick[] =
    sprint && sprintDay
      ? sprint.plan.queue.slice(0, sprintDay.newProblems.length + extraToday).map((pick) => ({ problem: pick.problem, reason: 'next' }))
      : dayPlan.filter((pick) => !progress.has(pick.problem.id)).slice(0, newRemaining);
  const untouched = listProblems.filter((p) => !progress.has(p.id)).length;
  const moreAvailable = sprint && sprintDay ? sprint.plan.queue.length > picks.length : untouched > picks.length;

  return {
    listProblems,
    picks,
    startedToday,
    untouched,
    moreAvailable,
    adapt,
    focusPicked: dayPlan.some((pick) => pick.reason === 'focus'),
  };
}

export interface ReviewPlan {
  /** 到期（含逾期）的題目，今天最可能忘的在前 */
  due: Problem[];
  /** 每天的複習上限內、今天要複習的到期題 */
  shown: Problem[];
  /** 超過上限、留到之後的題數 */
  later: number;
  /** 衝刺時，面試那天會忘記、提前到今天複習的題目（不在 due 裡、不受上限限制） */
  pulled: Problem[];
  /** 今天頁列出的複習題：shown 加上 pulled */
  today: Problem[];
  /** 今天已經複習了幾題 */
  doneToday: number;
  /** 今天的上限（設定的上限加上複習頁按「再多幾題」加的）；沒設定是不限 */
  cap?: number;
}

export interface DailyPlanInput {
  today: Day;
  /** 沒有設定紀錄時用預設值 */
  settings?: SettingsRecord;
  customProblems: readonly Problem[];
  attempts: readonly AttemptRecord[];
  /** 沒有給 progress 時，重算排程要用講解紀錄 */
  mocks?: readonly MockForSchedule[];
  /** 每一題標了哪些公司（衝刺的公司題） */
  companies?: ReadonlyMap<number, readonly string[]>;
  /** 已經算好的複習排程（網頁存在 IndexedDB 的）；沒給就用 buildProgress 從紀錄重算（伺服器） */
  progress?: ReadonlyMap<number, ProgressRecord>;
  /** 今天頁按「再來一題」多加的新題數 */
  extraNew?: number;
  /** 複習頁按「再多幾題」多加的複習上限 */
  extraReviews?: number;
}

export interface DailyPlan {
  today: Day;
  settings: SettingsRecord;
  catalog: Catalog;
  progress: ReadonlyMap<number, ProgressRecord>;
  sprint: SprintState | null;
  /** 衝刺中今天的計畫；沒有衝刺、面試當天和之後是 null */
  sprintDay: SprintDay | null;
  reviews: ReviewPlan;
  newProblems: NewProblemPlan;
}

/** 今天的計畫：題庫（內建加自訂）、複習排程、衝刺、自動調整難度和個人設定都在這裡組起來 */
export function buildDailyPlan(input: DailyPlanInput): DailyPlan {
  const { today, attempts } = input;
  const settings = input.settings ?? DEFAULT_SETTINGS;
  const catalog = buildCatalog([...input.customProblems]);
  const progress =
    input.progress ?? buildProgress({ attempts, mocks: input.mocks ?? [], customProblems: input.customProblems, settings });
  const companies = input.companies ?? new Map<number, readonly string[]>();
  const sprint = sprintStateOf({ settings, today, catalog, progress, attempts, companiesOf: (id) => companies.get(id) ?? [] });
  const sprintDay = sprint && sprint.daysLeft > 0 ? sprint.plan.days[0] : null;

  const due = dueProblems(catalog.problems, progress, today);
  // 衝刺時，面試那天會忘記的題目提前到最後幾天複習
  const pulled = (sprintDay?.pulled ?? []).filter((p) => !due.some((d) => d.id === p.id));
  // 每天最多複習幾題：最可能忘的先做，其他的留到之後（衝刺提前排的不受影響）
  const doneToday = reviewsDoneOn(attempts, today);
  const cap = settings.maxReviews === undefined ? undefined : settings.maxReviews + (input.extraReviews ?? 0);
  const { shown, later } = capDue(due, cap, doneToday);

  return {
    today,
    settings,
    catalog,
    progress,
    sprint,
    sprintDay,
    reviews: { due, shown, later, pulled, today: pulled.length > 0 ? [...shown, ...pulled] : shown, doneToday, cap },
    newProblems: planNewProblems({ settings, today, catalog, progress, attempts, sprint, extraToday: input.extraNew }),
  };
}
