import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { HintPanel } from '../components/HintPanel';
import { LeaveGuard } from '../components/LeaveGuard';
import { RecordForm } from '../components/RecordDialog';
import { SolvingStepsSheet, StepWizard } from '../components/SolvingSteps';
import { DifficultyTag, lastResultLabel, LeetCodeLink, PageHead, PlayPauseIcon, Sheet } from '../components/ui';
import { useInView } from '../components/useInView';
import { MOCK_MINUTES, type StepId } from '../data/interview';
import { getPattern } from '../data/patterns';
import type { Problem } from '../data/problems';
import { getI18n, useI18n } from '../i18n';
import { formatDuration } from '../lib/dates';
import { needsRewrite } from '../lib/stats';
import {
  clearPracticeSession,
  HINT_LEVELS,
  loadPracticeSession,
  savePracticeSession,
  suggestRating,
} from '../lib/practice';
import { useStopwatch } from '../lib/session';
import { useCatalog, useProgress, useToday } from '../store/queries';

// 白板第一次打開時才下載
const BoardEditor = lazy(async () => ({ default: (await import('../components/board/BoardEditor')).BoardEditor }));
const ReferenceBoardView = lazy(async () => ({ default: (await import('../components/board/ReferenceBoardView')).ReferenceBoardView }));

/**
 * 蓋在練習頁上的白板：自己的，或從它的選單打開的參考板書（關掉回到自己的白板）。
 * 都在這一頁打開，不換到白板頁：換頁會離開練習，計時歸零
 */
type BoardOverlay = 'mine' | 'reference';

export function PracticePage() {
  const { t } = useI18n();
  const { id } = useParams();
  const catalog = useCatalog();
  const problem = catalog.byId.get(Number(id));

  if (!problem && !catalog.loaded) return null;
  if (!problem) {
    return (
      <div className="page">
        <PageHead title={t.common.problemNotFound} lede={t.common.problemNotFoundLede(id ?? '')}>
          <div className="btn-row" style={{ marginTop: 16 }}>
            <Link className="btn" to="/problems">
              {t.common.backToProblems}
            </Link>
          </div>
        </PageHead>
      </div>
    );
  }
  return <PracticeSession key={problem.id} problem={problem} />;
}

function PracticeSession({ problem }: { problem: Problem }) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const progress = useProgress(problem.id);
  const [restored] = useState(() => loadPracticeSession(problem.id));
  const { elapsedSec, running, start, pause, snapshot } = useStopwatch(restored ?? undefined);
  const [hints, setHints] = useState(restored?.hints ?? 0);
  const [sawSolution, setSawSolution] = useState(restored?.sawSolution ?? false);
  const [finished, setFinished] = useState(restored?.finished ?? false);
  const [saved, setSaved] = useState(false);
  const [showPattern, setShowPattern] = useState(false);
  // 解題步驟現在在哪一步；按「我卡住了」時提示直接看這一步
  const [step, setStep] = useState<StepId>('clarify');
  const [stuckStep, setStuckStep] = useState<StepId | null>(null);
  const hintsRef = useRef<HTMLDivElement>(null);
  // 上面的大計時器看得到時，底部工具列不再寫一次時間（捲下去才出現）
  const timerRef = useRef<HTMLElement>(null);
  const timerInView = useInView(timerRef, !finished);
  const [board, setBoard] = useState<BoardOverlay | null>(null);
  const autoStarted = useRef(false);

  const targetSec = MOCK_MINUTES[problem.difficulty] * 60;
  const over = elapsedSec > targetSec;
  const isReview = !!progress;
  const day = useToday();
  // 手機上的「離開」：到期的題（在複習佇列裡）回複習頁，其他回今天頁
  const leaveTo = progress && progress.due <= day ? '/review' : '/';
  // 上次靠提示或解答的複習題，這次是重寫
  const rewrite = needsRewrite(progress);

  // 打開頁面就開始計時；重新整理後則照原本的狀態接續
  useEffect(() => {
    if (autoStarted.current || restored) return;
    autoStarted.current = true;
    start();
  }, [restored, start]);

  // 計時狀態或提示改變時存檔，重新整理不會遺失
  useEffect(() => {
    if (saved) return;
    savePracticeSession({ problemId: problem.id, ...snapshot(), hints, sawSolution, finished });
  }, [problem.id, running, hints, sawSolution, finished, saved, snapshot]);

  // 在 LeetCode 分頁作答時，從分頁標題就能看到時間
  useEffect(() => {
    document.title = t.practice.tabTitle(formatDuration(elapsedSec), !running, problem.title, t.app.name);
  }, [elapsedSec, running, problem.title, t]);
  useEffect(() => () => void (document.title = getI18n().t.app.name), []);

  // 儲存後等離開保護卸載，再回到上一頁
  useEffect(() => {
    if (!saved) return;
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate('/', { replace: true });
  }, [saved, navigate]);

  function togglePause() {
    if (running) pause();
    else start();
  }

  function finish() {
    pause();
    setFinished(true);
  }

  function keepGoing() {
    setFinished(false);
    start();
  }

  function revealHint() {
    setHints((n) => Math.min(HINT_LEVELS, n + 1));
    setShowPattern(true);
  }

  function revealHintTo(level: number) {
    setHints((n) => Math.min(HINT_LEVELS, Math.max(n, level)));
    setShowPattern(true);
  }

  const minutes = Math.max(1, Math.round(elapsedSec / 60));
  const pattern = getPattern(problem.pattern, locale);

  return (
    <div className="page">
      <PageHead title={`${problem.id}. ${problem.title}`}>
        <div className="detail-meta">
          <span className={rewrite ? 'chip chip-rewrite' : 'chip'}>
            {rewrite ? t.common.rewriteTag : isReview ? t.practice.reviewChip : t.practice.newChip}
          </span>
          <DifficultyTag difficulty={problem.difficulty} />
          {showPattern || hints > 0 ? (
            <span>{pattern.name}</span>
          ) : (
            <button className="btn btn-quiet btn-small" onClick={() => setShowPattern(true)}>
              {t.common.showPattern}
            </button>
          )}
          {progress && <span>{t.common.lastResult(lastResultLabel(t, progress))}</span>}
          {problem.premium && <span>{t.common.premium}</span>}
        </div>
        <div className="btn-row" style={{ marginTop: 16 }}>
          {/* 這頁要做的第一件事是去 LeetCode 寫，所以是主要的按鈕；解題步驟是選填 */}
          <LeetCodeLink slug={problem.slug} className="btn btn-primary">
            {t.common.solveOnLeetCode}
          </LeetCodeLink>
          <button type="button" className="btn" onClick={() => setBoard('mine')}>
            {t.practice.board}
          </button>
          <span className="sheet-note">{t.practice.tabHint}</span>
        </div>
      </PageHead>

      <div className="stack">
        {/* 寫完了：時間寫在紀錄的標題旁（花了幾分鐘），大計時器收起來，紀錄才在第一屏 */}
        {!finished && (
          <section className="sheet sheet-body" aria-label={t.common.timer} ref={timerRef}>
            <div className="timer">
              <span className="timer-value" data-over={over}>
                {formatDuration(elapsedSec)}
              </span>
              <span className="timer-limit">
                {t.practice.target(MOCK_MINUTES[problem.difficulty])}
                {over
                  ? t.practice.over(formatDuration(elapsedSec - targetSec))
                  : t.practice.left(formatDuration(targetSec - elapsedSec))}
                {!running && t.practice.paused}
              </span>
            </div>
            <div
              className="timer-track"
              role="progressbar"
              aria-label={t.common.elapsed}
              aria-valuemin={0}
              aria-valuemax={targetSec}
              aria-valuenow={Math.min(elapsedSec, targetSec)}
            >
              <div className="timer-fill" data-over={over} style={{ width: `${Math.min(100, (elapsedSec / targetSec) * 100)}%` }} />
            </div>
            <div className="btn-row" style={{ marginTop: 16 }}>
              <button className="btn" onClick={togglePause}>
                <PlayPauseIcon running={running} />
                {running ? t.common.pause : t.practice.resume}
              </button>
              {/* 手機上做題時收起了分頁列（styles.css），這裡留一個離開的按鈕；離開前照樣先確認 */}
              {/* 換到固定的頁面，不用上一頁：WebKit 上離開保護攔不到上一頁 */}
              <button type="button" className="btn btn-quiet practice-leave" onClick={() => navigate(leaveTo)}>
                {t.practice.leave}
              </button>
            </div>
          </section>
        )}

        {finished && (
          <Sheet
            title={t.record.title}
            id="record"
            note={t.practice.summary(minutes, hints, sawSolution)}
          >
            <div className="sheet-body">
              <RecordForm
                problem={problem}
                mode={isReview ? 'review' : 'practice'}
                askIdea
                insightFirst
                initialRating={suggestRating(hints, sawSolution)}
                initialMinutes={minutes}
                hints={hints}
                sawSolution={sawSolution}
                cancelLabel={t.practice.keepGoing}
                onCancel={keepGoing}
                onSaved={() => {
                  clearPracticeSession();
                  setSaved(true);
                }}
              />
            </div>
          </Sheet>
        )}

        {/* 做題時一次只露出一步；做完之後步驟變成選填，收起來放在紀錄下面 */}
        {finished ? (
          <SolvingStepsSheet problemId={problem.id} title={t.solving.optionalTitle} collapsible scriptButton />
        ) : (
          <StepWizard problemId={problem.id} onStepChange={setStep} onOpenBoard={() => setBoard('mine')} onFinish={finish} />
        )}

        {!finished && (
          <div ref={hintsRef}>
            <HintPanel
              problem={problem}
              used={hints}
              sawSolution={sawSolution}
              onReveal={revealHint}
              onRevealTo={revealHintTo}
              onOpenBoard={() => setBoard('mine')}
              onSolution={() => setSawSolution(true)}
              stuck={stuckStep}
              onStuckChange={setStuckStep}
              onUseAi={() => revealHintTo(1)}
            />
          </div>
        )}

        {/* 做題時固定在畫面下方：時間、我卡住了、完成，隨時按得到 */}
        {!finished && (
          <div className="practice-dock" role="group" aria-label={t.practice.dockLabel}>
            <span className="practice-dock-time" data-over={over} data-hidden={timerInView || undefined} aria-hidden={timerInView || undefined}>
              {formatDuration(elapsedSec)}
            </span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setStuckStep(step);
                hintsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            >
              {t.practice.stuck}
            </button>
            <button type="button" className="btn btn-primary" onClick={finish}>
              {t.practice.finish}
            </button>
          </div>
        )}
      </div>

      {!saved && (
        <LeaveGuard
          title={t.leave.practiceTitle}
          message={t.leave.practiceMessage}
          leaveLabel={t.leave.practiceLeave}
          onLeave={clearPracticeSession}
        />
      )}

      {board && (
        <Suspense fallback={null}>
          {board === 'mine' ? (
            <BoardEditor
              boardId={`p${problem.id}`}
              title={t.board.problemTitle(problem.id, problem.title)}
              caption={t.board.problemCaption}
              difficulty={problem.difficulty}
              problem={problem}
              onClose={() => setBoard(null)}
              onOpenReference={() => setBoard('reference')}
            />
          ) : (
            <ReferenceBoardView
              problem={problem}
              onClose={() => setBoard('mine')}
              onCopied={() => setBoard('mine')}
            />
          )}
        </Suspense>
      )}
    </div>
  );
}
