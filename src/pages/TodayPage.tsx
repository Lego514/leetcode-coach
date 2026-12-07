import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { EditAttemptDialog } from '../components/EditAttemptDialog';
import { LastWeekCard, TodayCard } from '../components/Motivation';
import { ProblemRow, RowActions } from '../components/ProblemRow';
import { QuickRecordDialog } from '../components/QuickRecordDialog';
import { ReminderBanner, useReminderSetup } from '../components/ReminderBanner';
import { RecordDialog } from '../components/RecordDialog';
import { SprintSummary } from '../components/SprintSummary';
import { useToast } from '../components/toast';
import { WelcomeCard } from '../components/WelcomeCard';
import { MicIcon, PageHead, Sheet } from '../components/ui';
import type { Problem } from '../data/problems';
import { useI18n } from '../i18n';
import { bold, rich } from '../i18n/rich';
import { getPattern } from '../data/patterns';
import { newOrderOf } from '../lib/catalog';
import type { NewPick } from '../lib/daily';
import { startOfWeek, type Day } from '../lib/dates';
import { explanationMark } from '../lib/explainProgress';
import { nextStep, oneExplanationAway } from '../lib/motivation';
import {
  capDue,
  dueProblems,
  finishDay,
  planToTarget,
  practiceAttempts,
  practicePortions,
  needsRewrite,
  reviewsDoneOn,
} from '../lib/stats';
import { useCloud } from '../store/cloud';
import { retentionOf } from '../store/progress';
import { updateSettings } from '../store/actions';
import { loadDemoData, useCanTryDemo } from '../store/demo';
import { useNewProblemPlan } from '../store/newProblems';
import { useSprint } from '../store/sprint';
import type { AttemptMode, AttemptRecord } from '../store/db';
import { useAttempts, useCardReviews, useCatalog, useMocks, useProgressMap, useRehearsals, useSettings, useToday } from '../store/queries';

const BANNER_KEY = 'coach:signin-banner-dismissed';
/** 設定頁的欄位：連過去會捲到那裡、游標放在欄位上（SettingsPage 的 useFocusFromLink） */
const TARGET_SETTING = '/settings#target-date';
const DAILY_NEW_SETTING = '/settings#daily-new';
/** 手機上今天頁只列幾題到期的複習（styles.css 的 .due-rows 要一樣） */
const PHONE_DUE_ROWS = 3;

function bannerDismissed(): boolean {
  try {
    return localStorage.getItem(BANNER_KEY) === '1';
  } catch {
    return false;
  }
}

/** 手機上沒登入時的提醒；桌面版側邊欄已經有登入按鈕，所以用 CSS 藏起來 */
function SignInBanner() {
  const { t } = useI18n();
  const { account } = useCloud();
  const [dismissed, setDismissed] = useState(bannerDismissed);
  if (account.kind !== 'signed-out' || dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(BANNER_KEY, '1');
    } catch {
      // 存不了就只在這次隱藏
    }
  };

  return (
    <aside className="signin-banner" aria-labelledby="signin-banner-title">
      <div className="signin-banner-text">
        <p className="signin-banner-title" id="signin-banner-title">
          {t.today.signInTitle}
        </p>
        <p className="signin-banner-body">{t.today.signInBody}</p>
      </div>
      <div className="btn-row">
        <Link className="btn btn-primary btn-small" to="/account">
          {t.nav.signIn}
        </Link>
        <button type="button" className="btn btn-quiet btn-small" onClick={dismiss}>
          {t.today.signInLater}
        </button>
      </div>
    </aside>
  );
}

export function TodayPage() {
  const { t, fmt, locale } = useI18n();
  const day = useToday();
  const { account } = useCloud();
  const toast = useToast();
  const reminderSetup = useReminderSetup();
  const tryDemo = async () => {
    await loadDemoData(day);
    toast(t.demo.loaded);
  };
  const settings = useSettings();
  const catalog = useCatalog();
  const { progress, loaded } = useProgressMap();
  const attempts = useAttempts();
  const cardReviews = useCardReviews();
  const rehearsals = useRehearsals();
  const mocks = useMocks();
  const sprint = useSprint();
  /** 衝刺中今天的計畫；面試當天和之後沒有 */
  const sprintDay = sprint && sprint.daysLeft > 0 ? sprint.plan.days[0] : null;
  const [recording, setRecording] = useState<{ problem: Problem; mode: AttemptMode } | null>(null);
  const [quickRecord, setQuickRecord] = useState(false);
  const [editing, setEditing] = useState<{ problem: Problem; attempt: AttemptRecord } | null>(null);
  // 「再來一題」多加的題數，只算當天
  const [extra, setExtra] = useState({ day, count: 0 });
  const extraToday = extra.day === day ? extra.count : 0;

  const listName = t.lists.labels[settings.activeList];
  const plan = useNewProblemPlan(extraToday);
  const { listProblems, picks: newPicks, startedToday, untouched, moreAvailable } = plan;
  // 沒有 LeetCode Premium 的人卡在 Premium 題：還沒決定要不要跳過（設定沒碰過）時，在新題下面問一次
  const askPremium = settings.skipPremium === undefined && newPicks.some((pick) => pick.problem.premium);
  const skipPremiumFromToday = () => {
    void updateSettings({ skipPremium: true });
    toast(t.today.premiumSkipped);
  };
  const dueNow = useMemo(() => dueProblems(catalog.problems, progress, day), [catalog, progress, day]);
  // 衝刺時，面試那天會忘記的題目提前到最後幾天複習
  const pulled = (sprintDay?.pulled ?? []).filter((p) => !dueNow.some((d) => d.id === p.id));
  // 每天最多複習幾題：最可能忘的先做，其他的留到之後（衝刺提前排的不受影響）
  const capped = capDue(dueNow, settings.maxReviews, reviewsDoneOn(attempts ?? [], day));
  const due = pulled.length > 0 ? [...capped.shown, ...pulled] : capped.shown;
  const pulledIds = new Set(pulled.map((p) => p.id));
  const rewrites = due.filter((p) => needsRewrite(progress.get(p.id))).length;

  const newMode = settings.newMode ?? 'mixed';
  const adaptNote = plan.adapt
    ? plan.adapt.state === 'easierTopUp'
      ? t.today.adaptEasierTopUp(plan.adapt.solo, plan.adapt.total)
      : plan.adapt.state === 'easier'
        ? t.today.adaptEasier(plan.adapt.solo, plan.adapt.total)
        : t.today.adaptReady(plan.adapt.solo, plan.adapt.total)
    : undefined;
  const newProblems = newPicks.map((pick) => pick.problem);
  const showPatterns = settings.showPatterns ?? false;
  const pickNote = (pick: NewPick): string | undefined => {
    if (pick.reason === 'mix') return t.today.pick.mix;
    if (pick.reason === 'topUp') return t.today.pick.topUp;
    if (pick.reason !== 'reinforce') return undefined;
    // 題型名稱不顯示時，也不在說明裡講出來
    return showPatterns ? t.today.pick.reinforceNamed(getPattern(pick.problem.pattern, locale).name) : t.today.pick.reinforce;
  };
  const focusName = settings.focusPattern ? getPattern(settings.focusPattern, locale).name : '';
  const grindOrder = newOrderOf(settings) === 'grind';
  const roadmapNote = grindOrder ? t.today.grindOrder(listName) : t.today.roadmapOrder(listName);
  const mixedNote = grindOrder ? t.today.pick.mixedGrindOrder(listName) : t.today.pick.mixedOrder(listName);
  const listNote = newMode === 'roadmap' ? roadmapNote : mixedNote;
  const planNote =
    newMode === 'focus' && settings.focusPattern
      ? plan.focusPicked
        ? t.today.pick.focusOrder(focusName)
        : t.today.pick.focusDone(focusName)
      : listNote;
  const beyondGoal = Math.max(0, startedToday - settings.dailyNew);
  // 看得到的只有今天做了幾題；怎麼挑的題（清單的順序、自動調整難度）收在 ⓘ
  const newNote = sprintDay ? undefined : beyondGoal > 0 ? t.today.extraNote(beyondGoal) : startedToday > 0 ? t.today.startedToday(startedToday) : undefined;
  const newInfo = [sprintDay ? t.today.sprint.newNote : planNote, adaptNote].filter((line): line is string => Boolean(line));

  // 做過微複習或開口練習的日子：上週回顧用（連續天數用下面的 portions）
  const otherDays = useMemo(() => [...(cardReviews ?? []), ...(rehearsals ?? [])].map((r) => r.day), [cardReviews, rehearsals]);
  // 每天練了幾份：連續天數、保護和補簽用（shared/streak.ts）
  const portions = useMemo(() => practicePortions(attempts ?? [], cardReviews ?? [], rehearsals ?? []), [attempts, cardReviews, rehearsals]);

  const practiced = practiceAttempts(attempts ?? []);
  const todayAttempts = practiced.filter((a) => a.day === day);
  // 今天做過的題，同一題做了兩次只列一次（編輯的是最後那次）；跟上面一樣用題目列，看得到下次複習的日子
  const lastToday = new Map<number, AttemptRecord>();
  for (const a of todayAttempts) {
    const prev = lastToday.get(a.problemId);
    if (!prev || a.at > prev.at) lastToday.set(a.problemId, a);
  }
  const doneToday = [...lastToday.values()].flatMap((attempt) => {
    const problem = catalog.byId.get(attempt.problemId);
    return problem ? [{ problem, attempt }] : [];
  });
  const cardsToday = (cardReviews ?? []).filter((r) => r.day === day).length;
  // 記得住、講清楚一次就「已熟練」的題；不算進今天的目標（選做的）
  const almostMastered = useMemo(() => {
    const explainedToday = new Set((mocks ?? []).filter((m) => m.day === day && explanationMark(m) !== null).map((m) => m.problemId));
    return oneExplanationAway(catalog.problems, progress, day, explainedToday);
  }, [mocks, catalog, progress, day]);
  const next = nextStep({ due: due.length, newProblems, cardsToday });
  const weekStart = startOfWeek(day);
  const thisWeek = practiced.filter((a) => a.day >= weekStart).length;

  const oneMore = () => setExtra({ day, count: extraToday + 1 });
  // 還沒真的練過一題（只標記了以前刷過的也算還沒）：歡迎卡和第一題留著，新題放在歡迎卡下面
  const firstRun = loaded && attempts !== undefined && practiced.length === 0;
  // 有排程了（含標記的題）：該複習的題目、登入和提醒的提示
  const returning = loaded && progress.size > 0;
  // 只寫過筆記、故事或白板的人不能載入示範資料：清除時會連自己的東西一起清掉
  const canTryDemo = useCanTryDemo() === true;

  // 到期的題目先到複習頁（先回想、再決定要不要重寫）；衝刺提前排的還沒到期，複習頁裡沒有，照樣計時做
  const rowActions = (p: Problem, mode: AttemptMode, review = false) => (
    <RowActions problem={p} review={review} onLog={() => setRecording({ problem: p, mode })} />
  );

  // 今天的新題：第一次打開時放在歡迎卡下面，之後放在複習下面
  const newSheet = (
    <Sheet
      title={t.today.newTitle}
      count={newProblems.length}
      id="new"
      note={newNote}
      info={
        newInfo.length > 0
          ? // 一句一行：前一句沒有句號，接在一起會黏成一句
            newInfo.map((line) => (
              <span key={line} style={{ display: 'block' }}>
                {line}
              </span>
            ))
          : undefined
      }
      actions={
        newProblems.length > 0 && moreAvailable ? (
          <button className="btn btn-small btn-quiet" onClick={oneMore}>
            {t.today.oneMore}
          </button>
        ) : undefined
      }
    >
      {newProblems.length > 0 ? (
        <ul className="rows">
          {newPicks.map((pick) => (
            <li key={pick.problem.id}>
              <ProblemRow
                problem={pick.problem}
                progress={undefined}
                today={day}
                marked
                // 預設不顯示模式：面試時沒人會告訴你是哪個模式，自己看出來也是練習
                showPattern={showPatterns}
                note={pickNote(pick)}
                actions={rowActions(pick.problem, 'practice')}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {/* 排到 Premium 題又還沒設定要不要跳過：問一次，按了就換成別的題（設定頁可以改回來） */}
      {newProblems.length > 0 && askPremium && (
        <p className="sheet-body premium-ask">
          <span className="sheet-note">{t.today.premiumAsk}</span>
          <button type="button" className="btn btn-small" onClick={skipPremiumFromToday}>
            {t.today.skipPremium}
          </button>
        </p>
      )}
      {newProblems.length === 0 && (
        <div className="sheet-empty">
          <p>
            {sprintDay?.phase === 'review'
              ? t.today.sprint.reviewOnly
              : sprintDay && sprintDay.newProblems.length === 0 && startedToday === 0
                ? t.today.sprint.noTime
                : untouched === 0 && !moreAvailable
                  ? t.today.listFinished(listName)
                  : t.today.newDone}
          </p>
          <div className="btn-row" style={{ marginTop: 12 }}>
            {moreAvailable && (
              <button className="btn btn-primary" onClick={oneMore}>
                {t.today.oneMore}
              </button>
            )}
            <Link className="btn" to="/problems">
              {t.today.openProblems}
            </Link>
          </div>
        </div>
      )}
    </Sheet>
  );

  return (
    <div className="page">
      <PageHead title={t.today.title} lede={t.today.lede(fmt.fullDay(day), listName)}>
        {loaded && sprint && <SprintSummary state={sprint} day={day} />}
        {loaded && !sprint && (
          <PlanSummary
            day={day}
            listName={listName}
            total={listProblems.length}
            untouched={untouched}
            dailyNew={settings.dailyNew}
            targetDate={settings.targetDate}
          />
        )}
      </PageHead>

      <div className="stack">
        {/* 第一次打開：歡迎卡的三個步驟，新題緊接在下面；複習、登入和提醒的提示等有了第一筆紀錄再出現 */}
        {firstRun && (
          <WelcomeCard
            listName={listName}
            dailyNew={settings.dailyNew}
            first={newProblems[0]}
            marked={progress.size}
            canTryDemo={account.kind !== 'signed-in' && canTryDemo}
            onTryDemo={() => void tryDemo()}
          />
        )}
        {firstRun && newSheet}

        {loaded && attempts && (
          <TodayCard
            portions={portions}
            next={next}
            // 還沒練過任何東西（題目、卡片、開口練習）：連續天數、這週七天先不畫
            firstRun={firstRun && portions.size === 0}
            tasks={{
              newDone: startedToday,
              newGoal: startedToday + newProblems.length,
              reviewDone: reviewsDoneOn(attempts, day),
              reviewGoal: reviewsDoneOn(attempts, day) + due.length,
            }}
            problems={listProblems}
            progress={progress}
            attempts={attempts}
            today={day}
          />
        )}

        {/* 一次只放一張提示：每日提醒的下一步（加入主畫面、登入、打開）優先，沒有的話才是登入提示。
            放在今天的目標下面：手機上第一屏要先看得到「下一步」 */}
        {returning && (reminderSetup.step !== 'none' ? <ReminderBanner setup={reminderSetup} /> : <SignInBanner />)}

        {/* 沒有到期的題就不放這張：目標卡也不畫「複習」的小框 */}
        {returning && due.length > 0 && (
          <Sheet
            title={t.today.dueTitle}
            count={due.length}
            id="due"
            note={pulled.length > 0 ? t.today.sprint.pulledNote(pulled.length) : capped.later > 0 ? t.today.dueLater(capped.later) : undefined}
            info={rewrites > 0 ? t.today.dueRewrite(rewrites) : undefined}
            actions={
              due.length > 0 ? (
                <Link className="btn btn-primary btn-small" to="/review">
                  {t.today.reviewAll}
                </Link>
              ) : undefined
            }
          >
            {/* 手機上只列前 3 題（styles.css 的 .due-rows），新題才不會被推到兩屏以下；其他的在複習頁 */}
            <ul className="rows due-rows">
              {due.map((p) => (
                <li key={p.id}>
                  <ProblemRow problem={p} progress={progress.get(p.id)} today={day} marked showPattern dueList actions={rowActions(p, 'review', !pulledIds.has(p.id))} />
                </li>
              ))}
            </ul>
            {due.length > PHONE_DUE_ROWS && (
              <Link className="due-more" to="/review">
                {t.today.dueMore(due.length - PHONE_DUE_ROWS)}
              </Link>
            )}
          </Sheet>
        )}

        {returning && !firstRun && newSheet}

        {almostMastered.length > 0 && (
          <Sheet title={t.today.masterTitle} id="almost-mastered" info={t.today.masterNote}>
            <ul className="rows">
              {almostMastered.map((p) => (
                <li key={p.id}>
                  <ProblemRow
                    problem={p}
                    progress={progress.get(p.id)}
                    today={day}
                    showPattern
                    actions={
                      <Link
                        className="btn btn-small"
                        to={`/mock?problem=${p.id}&kind=explain&from=today`}
                        aria-label={t.today.masterExplainLabel(p.title)}
                      >
                        <MicIcon />
                        {t.today.masterExplain}
                      </Link>
                    }
                  />
                </li>
              ))}
            </ul>
          </Sheet>
        )}

        <Sheet
          title={t.today.cardsTitle}
          id="cards"
          note={cardsToday > 0 ? t.today.cardsDone(cardsToday) : undefined}
          info={t.today.cardsInfo}
          actions={
            <Link className="btn btn-primary btn-small" to="/cards">
              {t.common.start}
            </Link>
          }
        >
          <p className="sheet-empty">{t.today.cardsLede}</p>
        </Sheet>

        {loaded && attempts && (
          <LastWeekCard attempts={attempts} otherDays={otherDays} problems={listProblems} retention={retentionOf(settings)} today={day} />
        )}

        <Sheet
          title={t.today.doneTitle}
          count={doneToday.length}
          id="done"
          info={doneToday.length === 0 ? t.today.doneEmpty : undefined}
          actions={
            <button className="btn btn-small" onClick={() => setQuickRecord(true)}>
              {t.today.recordOther}
            </button>
          }
        >
          {/* 還沒有紀錄時只留標題、「記錄其他題目」和這週的次數；怎麼記錄收在 ⓘ */}
          {doneToday.length > 0 && (
            <ul className="rows">
              {doneToday.map(({ problem: p, attempt }) => (
                <li key={p.id}>
                  <ProblemRow
                    problem={p}
                    progress={progress.get(p.id)}
                    today={day}
                    showPattern
                    actions={
                      <button
                        className="btn btn-small btn-quiet"
                        aria-label={t.editAttempt.actionLabel(p.title)}
                        onClick={() => setEditing({ problem: p, attempt })}
                      >
                        {t.editAttempt.action}
                      </button>
                    }
                  />
                </li>
              ))}
            </ul>
          )}
          <div className="inline-stats done-stats">
            <span>{rich(t.today.thisWeek(thisWeek), { b: bold })}</span>
          </div>
        </Sheet>
      </div>

      <RecordDialog problem={recording?.problem ?? null} mode={recording?.mode} onClose={() => setRecording(null)} />
      <QuickRecordDialog open={quickRecord} onClose={() => setQuickRecord(false)} />
      <EditAttemptDialog edit={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

interface PlanSummaryProps {
  day: Day;
  listName: string;
  total: number;
  untouched: number;
  dailyNew: number;
  targetDate?: Day;
}

interface PlanStat {
  label: string;
  value: string;
  unit?: string;
  /** 每天要做的題數超過設定時標出來 */
  warn?: boolean;
}

/** 清單進度：剩幾題、每天幾題、哪天做完（或距離目標日幾天），用一排數字卡一眼看完 */
function PlanSummary({ day, listName, total, untouched, dailyNew, targetDate }: PlanSummaryProps) {
  const { t, fmt } = useI18n();
  const p = t.today.plan;
  const progress = <PlanProgress listName={listName} done={total - untouched} total={total} />;

  if (untouched === 0) {
    return (
      <>
        {progress}
        <p className="today-plan">{t.today.planAllDone(listName)}</p>
      </>
    );
  }

  const problems = (n: number) => (n === 1 ? p.unitProblem : p.unitProblems);
  const days = (n: number) => (n === 1 ? p.unitDay : p.unitDays);
  const left: PlanStat = { label: p.left, value: String(untouched), unit: problems(untouched) };
  let stats: PlanStat[];
  let note: string | undefined;
  let action: { to: string; label: string; primary?: boolean; calendar?: boolean };

  const plan = targetDate ? planToTarget(untouched, day, targetDate) : null;
  if (targetDate && plan && plan.perDay !== null) {
    const behind = plan.perDay > dailyNew;
    stats = [
      { label: p.untilTarget(fmt.day(targetDate)), value: String(plan.daysLeft), unit: days(plan.daysLeft) },
      left,
      { label: p.needed, value: String(plan.perDay), unit: problems(plan.perDay), warn: behind },
    ];
    note = behind ? p.behind(dailyNew) : undefined;
    action = behind ? { to: DAILY_NEW_SETTING, label: p.raise, primary: true } : { to: TARGET_SETTING, label: p.changeTarget, calendar: true };
  } else if (targetDate) {
    // 目標日已經到了
    return (
      <>
        {progress}
        <p className="today-plan">{t.today.planTargetPassed(fmt.day(targetDate))}</p>
        <PlanAction to={TARGET_SETTING} label={p.newTarget} calendar />
      </>
    );
  } else {
    const finish = finishDay(untouched, dailyNew, day);
    stats = [left, { label: p.perDay, value: String(dailyNew), unit: problems(dailyNew) }];
    if (finish) stats.push({ label: p.finish, value: fmt.day(finish) });
    action = { to: TARGET_SETTING, label: p.setTarget, calendar: true };
  }

  return (
    <>
      {progress}
      <dl className="plan-stats">
        {stats.map((stat) => (
          <div key={stat.label} className="plan-stat" data-warn={stat.warn ? '' : undefined}>
            <dt>{stat.label}</dt>
            <dd>
              {stat.value}
              {stat.unit && (
                <>
                  {' '}
                  <span className="plan-stat-unit">{stat.unit}</span>
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <PlanAction note={note} {...action} />
    </>
  );
}

interface PlanActionProps {
  to: string;
  label: string;
  note?: string;
  primary?: boolean;
  /** 跟目標日期有關的按鈕加上日曆圖示 */
  calendar?: boolean;
}

function PlanAction({ to, label, note, primary, calendar }: PlanActionProps) {
  return (
    <div className="plan-actions">
      {note && <p>{note}</p>}
      <Link className={primary ? 'btn btn-small btn-primary' : 'btn btn-small'} to={to}>
        {calendar && (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M4 6.5h16M8 3v4M16 3v4M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z" />
          </svg>
        )}
        {label}
      </Link>
    </div>
  );
}

/** 清單完成度：已完成幾題 / 全部幾題 */
function PlanProgress({ listName, done, total }: { listName: string; done: number; total: number }) {
  const { t } = useI18n();
  const p = t.today.plan;
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className="plan-progress">
      <span className="plan-progress-label" aria-hidden>
        {p.done} <strong>{done}</strong> / {total}
      </span>
      <div
        className="plan-progress-track"
        role="progressbar"
        aria-label={p.progressLabel(listName)}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-valuetext={p.progressText(done, total)}
      >
        <div className="plan-progress-fill" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
