import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { MAKE_UP_DAYS, MAKE_UP_LIMIT, MAKE_UP_PERIOD, MAX_FREEZES, streakState, type Portions, type StreakState } from '../../shared/streak';
import { getPattern } from '../data/patterns';
import type { Problem } from '../data/problems';
import { useI18n } from '../i18n';
import { bold, rich } from '../i18n/rich';
import { problemsInList } from '../lib/catalog';
import { addDays, startOfWeek, type Day } from '../lib/dates';
import {
  conqueredNow,
  nextMilestone,
  type NextStep,
  paceOf,
  todayStatus,
  type TodayTasks,
  patternLevels,
  percent,
  progressBefore,
  readiness,
  weekSummary,
  winsFor,
  type WeekSummary,
} from '../lib/motivation';
import type { AttemptRecord, MetaRecord, ProgressRecord } from '../store/db';
import { targetMinutesOf } from '../store/progress';
import { loadAttemptsFor, useCatalog, useProgressMap, useSettings, useToday } from '../store/queries';
import { companionPose } from '../lib/companion';
import { nextStage, TREE_STAGES, treeStage } from '../lib/tree';
import { TreeSvg, useTree, type TreeProps } from './AlgorithmTree';
import { CompanionPet, useCompanion } from './Companion';
import { ArtIcon, LEVEL_ART } from './TreeArt';
import { useToast } from './toast';
import { PlayPauseIcon, Sheet, type SheetFold } from './ui';

// 讓人想繼續刷的畫面：今天的目標和連續天數保護、做完一題的慶祝、準備度、題型地圖、每週回顧

type DayState = 'done' | 'frozen' | 'madeUp' | 'pending' | 'missed' | 'today' | 'later';

/** 連續天數的保護畫成盾牌：存著的是上色、打勾的盾牌（光從左上方來，左半邊亮一點），空位是虛線的藍圖 */
function ShieldIcon({ filled }: { filled: boolean }) {
  return (
    <svg className="shield-icon" data-filled={filled || undefined} viewBox="0 0 24 24" aria-hidden>
      <path className="shield-body" d="M12 2.5 4.5 5.4v5.8c0 4.7 3.1 8.8 7.5 10.3 4.4-1.5 7.5-5.6 7.5-10.3V5.4L12 2.5Z" />
      {filled && (
        <>
          <path className="shield-lit" d="M12 2.5 4.5 5.4v5.8c0 4.7 3.1 8.8 7.5 10.3Z" />
          <path className="shield-check" d="m8.6 12.2 2.4 2.4 4.4-4.6" />
        </>
      )}
    </svg>
  );
}

/**
 * 保護用完、還能補簽的日子：告訴使用者今天再做幾份就補得上、最晚哪天。
 * 一份是一題、一回合卡片或一次開口練習（shared/streak.ts 的 dayPortions）
 */
function MakeUpOffer({ state, today }: { state: StreakState; today: Day }) {
  const { t, fmt } = useI18n();
  const m = t.motivation;
  if (state.pending.length === 0) return null;
  // 每個等著補簽的日子要多一份；今天還沒練的話，今天自己也要一份
  const need = state.pending.length + (state.practicedToday ? 0 : 1);
  const deadline = state.pending[0].deadline;
  return (
    <div className="streak-make-up" role="status">
      <p>{rich(m.makeUpOffer(state.pending.map((p) => fmt.weekday(p.day)).join(m.listSeparator), need), { b: bold })}</p>
      <p className="today-card-muted">
        {deadline === today ? m.makeUpLastDay : m.makeUpDeadline(fmt.day(deadline))} {m.portionHint}
      </p>
      <Link className="btn btn-small" to="/cards">
        {m.makeUpCards}
      </Link>
    </div>
  );
}

/** 週曆上一天的小圓點（跟這週七天同一套樣子），規則說明拿來當圖示 */
function DayDot({ state }: { state: 'done' | 'frozen' | 'pending' | 'madeUp' }) {
  return (
    <span className="streak-day" data-state={state} aria-hidden>
      <span className="streak-dot">
        {state === 'frozen' && <ShieldIcon filled />}
        {(state === 'done' || state === 'madeUp') && (
          <svg className="streak-check" viewBox="0 0 24 24">
            <path d="m7.5 12.5 3 3 6-6.5" />
          </svg>
        )}
        {state === 'pending' && (
          <svg className="streak-plus" viewBox="0 0 24 24">
            <path d="M12 7.5v9M7.5 12h9" />
          </svg>
        )}
      </span>
    </span>
  );
}

/** 規則圖示裡「變成」的小箭頭 */
function RuleArrow() {
  return (
    <svg className="shield-rule-arrow" viewBox="0 0 16 16" aria-hidden>
      <path d="M2.5 8h10M9 4.5 12.5 8 9 11.5" />
    </svg>
  );
}

/**
 * 保護和補簽的規則：平常收起來，按盾牌旁邊的「?」才打開。
 * 每條規則用週曆上的圓點畫出「哪天怎樣 → 變成怎樣」，細節（上限、不算天數）放在最下面一行小字
 */
function ShieldRules({ id }: { id: string }) {
  const { t } = useI18n();
  const m = t.motivation;
  return (
    <div className="shield-rules" id={id}>
      <ul>
        <li>
          <span className="shield-rule-art">
            <DayDot state="done" />
            <RuleArrow />
            <ShieldIcon filled />
          </span>
          <span>{m.ruleEarn(MAX_FREEZES)}</span>
        </li>
        <li>
          <span className="shield-rule-art">
            <DayDot state="frozen" />
          </span>
          <span>{m.ruleUse}</span>
        </li>
        <li>
          <span className="shield-rule-art">
            <DayDot state="pending" />
            <RuleArrow />
            <DayDot state="madeUp" />
          </span>
          <span>{m.ruleMakeUp(MAKE_UP_DAYS)}</span>
        </li>
      </ul>
      <p className="today-card-muted">
        {m.ruleFine(MAKE_UP_LIMIT, MAKE_UP_PERIOD)} {m.portionHint}
      </p>
    </div>
  );
}

/** 「下一步」按鈕連到哪裡 */
function nextStepTarget(step: NextStep): string {
  if (step.kind === 'review') return '/review';
  if (step.kind === 'new') return `/practice/${step.problem.id}`;
  return '/cards';
}

/** 「▶ 下一步：…」：今天的目標卡和複習做完的畫面共用 */
export function NextStepLink({ step, small = false }: { step: NextStep; small?: boolean }) {
  const { t } = useI18n();
  const m = t.motivation;
  const label = step.kind === 'review' ? m.nextReview(step.count) : step.kind === 'new' ? m.nextNew(step.problem.id, step.problem.title) : m.nextCards;
  return (
    <Link className={small ? 'btn btn-primary btn-small today-next' : 'btn btn-primary'} to={nextStepTarget(step)}>
      <PlayPauseIcon running={false} />
      {label}
    </Link>
  );
}

/**
 * 今天頁最上面的一張卡：今天的目標（做 1 題或一回合卡片）、這週七天、連續天數保護、下一個目標，
 * 左邊是小的演算法樹，點進去看完整的。
 * 第一次打開（firstRun）時歡迎卡已經寫了第一步做什麼：這裡只留新題的小框、樹和卡皮巴拉，
 * 「下一步」、連續天數、這週七天和下一個目標等記了第一題再出現
 */
export function TodayCard({
  portions,
  tasks,
  next: step,
  firstRun = false,
  ...tree
}: TreeProps & { portions: Portions; tasks: Omit<TodayTasks, 'checkedIn'>; next: NextStep | null; firstRun?: boolean }) {
  const { t, locale } = useI18n();
  const m = t.motivation;
  const { today } = tree;
  const state = useMemo(() => streakState(portions, today), [portions, today]);
  const model = useTree(tree);
  const companion = useCompanion();
  const [rulesOpen, setRulesOpen] = useState(false);
  const milestone = useMemo(() => nextMilestone(tree.problems, tree.progress, today), [tree.problems, tree.progress, today]);
  const frozen = new Set(state.frozen);
  const madeUp = new Set(state.madeUp);
  const pending = new Set(state.pending.map((p) => p.day));
  const weekStart = startOfWeek(today);
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const stateOf = (day: Day): DayState => {
    if (day > today) return 'later';
    if (portions.has(day)) return 'done';
    if (frozen.has(day)) return 'frozen';
    if (madeUp.has(day)) return 'madeUp';
    if (pending.has(day)) return 'pending';
    return day === today ? 'today' : 'missed';
  };
  const { ready, fading, fruits } = model.state;
  const next = nextStage(model.state.started);
  const status = todayStatus({ ...tasks, checkedIn: state.practicedToday });
  // 卡皮巴拉今天的樣子：還沒練在床上睡、還沒做完在用電腦、做完了喝珍奶或泡溫泉
  const pose = companion && companionPose(companion.mood === 'happy', status === 'allDone', today);
  const left = Math.max(0, tasks.newGoal - tasks.newDone) + Math.max(0, tasks.reviewGoal - tasks.reviewDone);
  // 還沒做完的新題、複習可以點：新題捲到下面的清單，複習打開複習頁
  const pill = (done: boolean, text: string, to?: string) => {
    const link = to && !done;
    return (
      <li className="today-task" data-done={done || undefined} data-link={link || undefined}>
        {link ? (
          <Link to={to}>
            {text}
            <svg className="today-task-more" viewBox="0 0 16 16" aria-hidden>
              <path d="m6 3.5 4.5 4.5L6 12.5" />
            </svg>
          </Link>
        ) : (
          text
        )}
      </li>
    );
  };

  return (
    <section className="sheet streak-card" aria-labelledby="streak-title">
      <div className="sheet-head">
        <h2 className="sheet-title" id="streak-title">
          {m.goalTitle}
        </h2>
        {/* 打卡了、還沒做完時不寫：上面的「今日已打卡」和新題、複習的進度已經說了；第一次打開也不寫（還沒有連續天數可講） */}
        {status !== 'checkedIn' && !firstRun && (
          <p className="sheet-note" data-done={status === 'allDone' || undefined}>
            {status === 'allDone' ? m.goalDone : state.streak > 0 ? m.goalTodo : m.goalStart}
          </p>
        )}
      </div>
      <div className="sheet-body today-card" data-rules={rulesOpen || undefined} data-first={firstRun || undefined}>
        {/* 第一屏就要看得到「現在做什麼」：進度旁邊是下一步的按鈕 */}
        <div className="today-top">
          <ul className="today-tasks" aria-label={m.tasksLabel}>
            {pill(state.practicedToday, state.practicedToday ? m.checkedIn : m.notCheckedIn)}
            {tasks.newGoal > 0 && pill(tasks.newDone >= tasks.newGoal, m.newTasks(tasks.newDone, tasks.newGoal), '/#new')}
            {tasks.reviewGoal > 0 && pill(tasks.reviewDone >= tasks.reviewGoal, m.reviewTasks(tasks.reviewDone, tasks.reviewGoal), '/review')}
          </ul>
          {step && !firstRun && <NextStepLink step={step} small />}
        </div>
        {tree.problems.length > 0 && (
          <div className="today-card-tree">
            <Link to="/progress#algorithm-tree" aria-label={t.tree.seeFull}>
              <TreeSvg {...model} labels={false} ariaLabel={t.tree.label(ready, tree.problems.length)} companion={companion && pose ? { ...companion, pose } : undefined} />
            </Link>
            <p className="today-card-caption">
              <strong>{t.tree.stages[model.stage]}</strong>
              <span>{next ? t.tree.nextStage(next.needed, t.tree.stageGoals[next.stage]) : t.tree.summary(ready, fading.length, fruits)}</span>
            </p>
          </div>
        )}
        {/* 寬的畫面右上角是空的：放一隻大一點的卡皮巴拉和對話框；窄的畫面牠在樹下（見 styles.css） */}
        {companion && pose && <CompanionPet companion={companion} pose={pose} left={left} />}
        {!firstRun && (
          <>
            <div className="today-card-stats">
              {frozen.has(addDays(today, -1)) && (
                <p className="streak-saved">
                  <ShieldIcon filled />
                  {m.frozeYesterday}
                </p>
              )}
              {madeUp.has(addDays(today, -1)) && <p className="streak-saved">{m.madeUpYesterday}</p>}
              <MakeUpOffer state={state} today={today} />
              <p>{rich(m.streak(state.streak), { b: bold })}</p>
              <div className="shield-row">
                <span aria-hidden>{m.shieldsTitle}</span>
                {Array.from({ length: MAX_FREEZES }, (_, i) => (
                  <ShieldIcon key={i} filled={i < state.freezes} />
                ))}
                <span className="visually-hidden">{m.shieldCount(state.freezes, MAX_FREEZES)}</span>
                <button
                  type="button"
                  className="help-dot"
                  aria-expanded={rulesOpen}
                  aria-controls="shield-rules"
                  aria-label={m.shieldRules}
                  title={m.shieldRules}
                  onClick={() => setRulesOpen((open) => !open)}
                >
                  ?
                </button>
              </div>
              <p className="today-card-muted">
                {state.freezes >= MAX_FREEZES ? m.freezesFull : state.practicedToday ? m.earnedToday : m.earnToday}
              </p>
            </div>
            {rulesOpen && <ShieldRules id="shield-rules" />}
            <ol className="streak-week today-card-week" aria-label={m.weekLabel}>
              {week.map((day, i) => {
                const s = stateOf(day);
                return (
                  <li key={day} className="streak-day" data-state={s} aria-label={m.dayLabel(m.weekdays[i], m.dayStates[s])}>
                    <span className="streak-dot" aria-hidden>
                      {s === 'frozen' && <ShieldIcon filled />}
                      {(s === 'done' || s === 'madeUp') && (
                        <svg className="streak-check" viewBox="0 0 24 24">
                          <path d="m7.5 12.5 3 3 6-6.5" />
                        </svg>
                      )}
                      {/* 還能補簽：再做一份就補上 */}
                      {s === 'pending' && (
                        <svg className="streak-plus" viewBox="0 0 24 24">
                          <path d="M12 7.5v9M7.5 12h9" />
                        </svg>
                      )}
                    </span>
                    <span className="streak-weekday" aria-hidden>
                      {m.weekdays[i]}
                    </span>
                  </li>
                );
              })}
            </ol>
            {milestone && (
              // 小芽重寫出來也算：寫在滑鼠移上去的說明裡，畫面上只留一句
              <p className="today-milestone" title={milestone.kind === 'pattern' && milestone.sprouts > 0 ? m.milestoneSprouts(milestone.sprouts) : undefined}>
                {milestone.kind === 'pattern'
                  ? m.milestonePattern(milestone.needed, getPattern(milestone.pattern, locale).name, m.levels[milestone.level])
                  : m.milestoneReadiness(milestone.needed, milestone.percent)}
              </p>
            )}
            <div className="today-card-actions">
              <div className="btn-row">
                {fading.length > 0 && (
                  <Link className="btn btn-small btn-primary" to="/review">
                    {t.tree.review(fading.length)}
                  </Link>
                )}
                <Link className="btn btn-small" to="/progress#algorithm-tree">
                  {t.tree.seeFull}
                </Link>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

/**
 * 做完一題時慶祝：征服了這題（之前靠提示，這次自己解出），或題型升到「會了」「精通」。
 * 看的是排程的變化，所以練習、複習、模擬面試、補記錄都算；同步一次帶進很多筆時不慶祝
 */
export function WinWatcher() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const { progress, loaded } = useProgressMap();
  const catalog = useCatalog();
  const { activeList } = useSettings();
  const day = useToday();
  const previous = useRef<ReadonlyMap<number, ProgressRecord> | null>(null);

  useEffect(() => {
    if (!loaded) return;
    const before = previous.current;
    previous.current = progress;
    if (!before || before === progress) return;
    const changed = [...progress.values()].filter((r) => (before.get(r.problemId)?.attempts ?? 0) !== r.attempts);
    if (changed.length !== 1) return;
    const record = changed[0];
    if (record.attempts !== (before.get(record.problemId)?.attempts ?? 0) + 1 || record.lastDay !== day) return;
    const problem = catalog.byId.get(record.problemId);
    if (!problem) return;
    const list = problemsInList(catalog, activeList);
    const wins = winsFor(problem, list, before, progress, day);
    // 樹長到下一個階段（例如發芽、長成小樹苗）
    const stageBefore = treeStage(list.filter((p) => before.has(p.id)).length);
    const stageAfter = treeStage(list.filter((p) => progress.has(p.id)).length);
    if (stageAfter !== stageBefore && TREE_STAGES.indexOf(stageAfter) > TREE_STAGES.indexOf(stageBefore)) {
      toast(t.tree.stageUp[stageAfter], 'win', <ArtIcon art={stageAfter} />);
    }
    // 時間要看這題的所有紀錄：征服時比第一次，自己解出時比之前最快的一次。
    // 征服也看紀錄：複習頁只回想、沒寫程式的不算
    void loadAttemptsFor(problem.id).then((attempts) => {
      const pace = paceOf(attempts);
      const conqueredFrom = conqueredNow(attempts);
      if (conqueredFrom) {
        toast(
          pace.first && pace.now
            ? t.motivation.conqueredTime(problem.title, pace.first, pace.now)
            : t.motivation.conquered(problem.title, t.ratings[conqueredFrom].label),
          'win',
          <ArtIcon art="fruit" />,
        );
      }
      for (const win of wins) {
        // 開花的題型長花，升到上手長出葉子
        toast(
          t.motivation.levelUp(getPattern(win.pattern, locale).name, t.motivation.levels[win.level]),
          'win',
          <ArtIcon art={win.level === 3 ? 'flower' : 'leaf'} />,
        );
      }
      if (!conqueredFrom && record.lastRating === 'solo' && pace.now && pace.previousBest && pace.now < pace.previousBest) {
        toast(t.motivation.personalBest(problem.title, pace.now, pace.previousBest), 'win');
      }
    });
  }, [progress, loaded, catalog, activeList, day, toast, t, locale]);

  return null;
}

/** 面試準備度：清單裡現在會的題目，分難度，也算你標記過的公司 */
export function ReadinessSheet({
  problems,
  all,
  progress,
  meta,
  today,
}: {
  problems: readonly Problem[];
  all: readonly Problem[];
  progress: ReadonlyMap<number, ProgressRecord>;
  meta: ReadonlyMap<number, MetaRecord>;
  today: Day;
}) {
  const { t } = useI18n();
  const m = t.motivation;
  const result = useMemo(() => readiness(problems, progress, today), [problems, progress, today]);
  // 標得最多的幾家公司；公司的題目不限目前的清單
  const companies = useMemo(() => {
    const byCompany = new Map<string, Problem[]>();
    for (const p of all) {
      for (const company of meta.get(p.id)?.companies ?? []) byCompany.set(company, [...(byCompany.get(company) ?? []), p]);
    }
    return [...byCompany]
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .slice(0, 6)
      .map(([company, list]) => ({ company, ...readiness(list, progress, today) }));
  }, [all, meta, progress, today]);

  return (
    <Sheet title={m.readinessTitle} id="readiness" info={m.readinessNote}>
      <div className="sheet-body readiness">
        <p className="readiness-value">
          <strong>{percent(result.ready, result.total)}%</strong>
          <span>{m.readinessValue(result.ready, result.total)}</span>
        </p>
        <MeterLegend />
        <div className="difficulty-bars">
          {result.byDifficulty
            .filter((d) => d.total > 0)
            .map((d) => (
              <Meter key={d.difficulty} label={m.readinessLabel(d.difficulty)} value={d.ready} started={d.started} max={d.total}>
                <span className="difficulty" data-level={d.difficulty}>
                  {d.difficulty}
                </span>
              </Meter>
            ))}
        </div>
        <h3 className="readiness-subtitle">{m.companiesTitle}</h3>
        {companies.length === 0 ? (
          <p className="sheet-note">{m.companiesHint}</p>
        ) : (
          <div className="difficulty-bars">
            {companies.map((c) => (
              <Meter key={c.company} label={m.companyLabel(c.company)} value={c.ready} started={c.started} max={c.total}>
                <span className="readiness-company">{c.company}</span>
              </Meter>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** 長條的圖例：深色是會了、淺色是做過但還不算會了 */
function MeterLegend() {
  const { t } = useI18n();
  return (
    <p className="meter-legend" aria-hidden="true">
      <span>
        <i className="meter-swatch" data-kind="ready" />
        {t.words.ready}
      </span>
      <span>
        <i className="meter-swatch" data-kind="started" />
        {t.motivation.startedNotReady}
      </span>
    </p>
  );
}

/** 一條長條：深色是會了（value），後面淺色疊著做過（started） */
function Meter({ label, value, started, max, children }: { label: string; value: number; started: number; max: number; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="meter-row">
      {children}
      <div
        className="meter meter-stacked"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={t.motivation.meterText(value, started, max)}
      >
        <div className="meter-fill meter-fill-started" style={{ width: `${percent(started, max)}%` }} />
        <div className="meter-fill" style={{ width: `${percent(value, max)}%` }} />
      </div>
      <span className="meter-value">
        {value} / {max}
      </span>
    </div>
  );
}

/** 題型地圖：照學習路線排，每個題型一格，等級越高顏色越深 */
export function PatternMap({ problems, progress, today }: { problems: readonly Problem[]; progress: ReadonlyMap<number, ProgressRecord>; today: Day }) {
  const { t, locale } = useI18n();
  const m = t.motivation;
  const levels = useMemo(() => patternLevels(problems, progress, today), [problems, progress, today]);
  if (levels.length === 0) return null;
  return (
    <Sheet title={m.mapTitle} id="pattern-map" info={m.mapNote}>
      <ol className="sheet-body pattern-map">
        {levels.map((p) => {
          const name = getPattern(p.pattern, locale).name;
          return (
            <li key={p.pattern}>
              <Link
                className="pattern-tile"
                data-level={p.level}
                to={`/patterns/${p.pattern}`}
                aria-label={m.mapTile(name, m.levels[p.level], p.ready, p.total)}
              >
                <ArtIcon art={LEVEL_ART[p.level]} className="pattern-tile-art" />
                <span className="pattern-tile-name">{name}</span>
                <span className="pattern-tile-level">
                  {m.levels[p.level]} · {m.mapCount(p.ready, p.total)}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </Sheet>
  );
}

interface RecapInput {
  attempts: readonly AttemptRecord[];
  /** 做過微複習、講解練習的日子，也算有練習 */
  otherDays: readonly Day[];
  problems: readonly Problem[];
  retention: number;
  today: Day;
}

/** 準備度在某一天開始時是多少 */
function readinessAt(input: RecapInput, day: Day): number {
  const result = readiness(input.problems, progressBefore(input.attempts, day, input.retention, targetMinutesOf(input.problems)), day);
  return percent(result.ready, result.total);
}

const RECAP_ROWS: (keyof WeekSummary)[] = ['days', 'sessions', 'newProblems', 'conquered', 'solo', 'minutes'];

export interface RecapNumbers {
  current: WeekSummary;
  previous: WeekSummary;
  /** 上週一開始時的準備度（%） */
  from: number;
  /** 現在的準備度（%） */
  now: number;
}

/** 本週（到今天）、上週的摘要，和準備度從上週一到現在的變化 */
export function useRecapNumbers({ progress, ...input }: RecapInput & { progress: ReadonlyMap<number, ProgressRecord> }): RecapNumbers {
  const { attempts, otherDays, problems, retention, today } = input;
  const thisWeek = startOfWeek(today);
  const lastWeek = addDays(thisWeek, -7);
  const [current, previous] = useMemo(
    () => [weekSummary(attempts, otherDays, thisWeek), weekSummary(attempts, otherDays, lastWeek)],
    [attempts, otherDays, thisWeek, lastWeek],
  );
  const from = useMemo(() => readinessAt({ attempts, otherDays, problems, retention, today }, lastWeek), [attempts, otherDays, problems, retention, today, lastWeek]);
  const now = useMemo(() => {
    const r = readiness(problems, progress, today);
    return percent(r.ready, r.total);
  }, [problems, progress, today]);
  return { current, previous, from, now };
}

/** 每週回顧：本週（到今天）和上週並排，加上準備度從上週一到現在的變化 */
export function WeeklyRecap({ recap, fold }: { recap: RecapNumbers; fold?: SheetFold }) {
  const { t } = useI18n();
  const m = t.motivation;
  const { current, previous, from, now } = recap;

  return (
    <Sheet title={m.recapTitle} id="weekly-recap" note={m.readinessChange(from, now)} fold={fold}>
      <div className="sheet-body">
        <table className="data-table recap-table">
          <thead>
            <tr>
              <th scope="col" />
              <th scope="col">{m.recapThisWeek}</th>
              <th scope="col">{m.recapLastWeek}</th>
            </tr>
          </thead>
          <tbody>
            {RECAP_ROWS.map((key) => (
              <tr key={key}>
                <th scope="row">{m.recapRows[key]}</th>
                <td>{current[key]}</td>
                <td>{previous[key]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="field-hint" style={{ marginTop: 8 }}>
          {m.recapConqueredHint}
        </p>
      </div>
    </Sheet>
  );
}

const RECAP_DISMISS_KEY = 'leetcode-coach:last-week-dismissed';

function dismissedWeek(): string | null {
  try {
    return localStorage.getItem(RECAP_DISMISS_KEY);
  } catch {
    return null;
  }
}

/** 今天頁：每週的前三天放一張上週回顧，按「知道了」這週就不再出現 */
export function LastWeekCard(input: RecapInput) {
  const { t } = useI18n();
  const m = t.motivation;
  const { attempts, otherDays, today } = input;
  const thisWeek = startOfWeek(today);
  const lastWeek = addDays(thisWeek, -7);
  const [dismissed, setDismissed] = useState(() => dismissedWeek() === thisWeek);
  const summary = useMemo(() => weekSummary(attempts, otherDays, lastWeek), [attempts, otherDays, lastWeek]);
  const { problems, retention } = input;
  const change = useMemo(() => {
    const at = { attempts, otherDays, problems, retention, today };
    return [readinessAt(at, lastWeek), readinessAt(at, thisWeek)] as const;
  }, [attempts, otherDays, problems, retention, today, lastWeek, thisWeek]);

  if (dismissed || today >= addDays(thisWeek, 3) || summary.days === 0) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(RECAP_DISMISS_KEY, thisWeek);
    } catch {
      // 存不了就只在這次關掉
    }
    setDismissed(true);
  };
  return (
    <Sheet title={m.lastWeekTitle} id="last-week">
      <div className="sheet-empty">
        <p>
          {rich(m.lastWeek(summary.days, summary.sessions, summary.newProblems, summary.conquered), { b: bold })}{' '}
          {change[1] !== change[0] && m.lastWeekReadiness(change[0], change[1])}
        </p>
        <div className="btn-row" style={{ marginTop: 12 }}>
          <Link className="btn" to="/progress">
            {m.seeProgress}
          </Link>
          <button type="button" className="btn btn-quiet" onClick={dismiss}>
            {m.dismiss}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
