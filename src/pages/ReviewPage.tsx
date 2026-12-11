import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { SaveStatus, useAutosave } from '../components/autosave';
import { NextStepLink } from '../components/Motivation';
import { useToast } from '../components/toast';
import { ReviewForecast } from '../components/ReviewForecast';
import { SpotArt } from '../components/SpotArt';
import { ReferenceExplanation } from '../components/ReferenceExplanation';
import { StuckNotes } from '../components/StuckNotes';
import { DifficultyTag, lastResultLabel, MicIcon, PageHead, Sheet } from '../components/ui';
import { getPattern } from '../data/patterns';
import type { Problem } from '../data/problems';
import { useI18n } from '../i18n';
import { diffDays } from '../lib/dates';
import { languageLabel } from '../lib/languages';
import { RATINGS, recallOn, schedule, type Rating } from '../lib/srs';
import { capDue, dueProblems, dueState, needsRewrite, reviewForecast, reviewsDoneOn } from '../lib/stats';
import { nextStep } from '../lib/motivation';
import { recallPercent } from '../lib/tree';
import { recordAttempt, saveNote } from '../store/actions';
import type { ProgressRecord } from '../store/db';
import { useNewProblemPlan } from '../store/newProblems';
import { retentionOf } from '../store/progress';
import { useAttempts, useCardReviews, useCatalog, useNote, useProgressMap, useSettings, useToday } from '../store/queries';

export function ReviewPage() {
  const { t, fmt } = useI18n();
  const day = useToday();
  const catalog = useCatalog();
  const { progress, loaded } = useProgressMap();
  const settings = useSettings();
  const attempts = useAttempts();
  const [skipped, setSkipped] = useState<number[]>([]);
  const [doneCount, setDoneCount] = useState(0);
  // 在清單上點了哪一題，就先做它；從今天頁的「複習」來的（?problem=N）也是
  const [params] = useSearchParams();
  const [picked, setPicked] = useState<number | null>(() => Number(params.get('problem')) || null);
  // 做完今天的上限後，按「再複習 5 題」加上去（只算這次打開的時候）
  const [extra, setExtra] = useState(0);

  const due = useMemo(() => dueProblems(catalog.problems, progress, day), [catalog, progress, day]);
  const cap = settings.maxReviews === undefined ? undefined : settings.maxReviews + extra;
  const doneToday = reviewsDoneOn(attempts ?? [], day);
  const { shown, later } = capDue(due, cap, doneToday);
  // 接下來 7 天：只算題庫裡還有的題目（刪掉的自訂題不算）
  const forecast = reviewForecast(
    catalog.problems.flatMap((p) => progress.get(p.id) ?? []),
    day,
    cap,
    doneToday,
  );
  // 評分後題目的到期日會往後移，自動離開佇列；跳過的題目排到最後；點了清單上的題目就排到最前面
  const ordered = [...shown.filter((p) => !skipped.includes(p.id)), ...shown.filter((p) => skipped.includes(p.id))];
  const first = ordered.find((p) => p.id === picked);
  const queue = first ? [first, ...ordered.filter((p) => p !== first)] : ordered;
  const current = queue[0];

  // 複習做完（或本來就沒有要複習的）：接著做今天的第一題新題，或一回合卡片，跟今天頁的「下一步」一樣
  const newPlan = useNewProblemPlan();
  const cardsToday = (useCardReviews() ?? []).filter((r) => r.day === day).length;
  const next = nextStep({ due: 0, newProblems: newPlan.picks.map((pick) => pick.problem), cardsToday });

  const nextDue = useMemo(() => {
    let min: string | null = null;
    for (const p of progress.values()) if (p.due > day && (!min || p.due < min)) min = p.due;
    return min;
  }, [progress, day]);

  return (
    <div className="page">
      <PageHead title={t.review.title} lede={t.review.lede} info={t.review.info} />
      <div className="stack">
        {!loaded ? null : current ? (
          <ReviewCard
            key={current.id}
            problem={current}
            progress={progress.get(current.id)!}
            remaining={queue.length}
            doneCount={doneCount}
            today={day}
            onRated={() => {
              setDoneCount((n) => n + 1);
              setSkipped((s) => s.filter((id) => id !== current.id));
            }}
            onSkip={() => {
              setPicked(null);
              setSkipped((s) => [...s.filter((id) => id !== current.id), current.id]);
            }}
          />
        ) : later > 0 && settings.maxReviews !== undefined ? (
          <Sheet title={t.review.capTitle(settings.maxReviews + extra)} id="review-cap">
            <div className="sheet-empty sheet-empty-art">
              <SpotArt spot="watered" />
              <div>
                <p>{t.review.capBody(later)}</p>
                <div className="btn-row" style={{ marginTop: 12 }}>
                  <button type="button" className="btn btn-primary" onClick={() => setExtra((n) => n + 5)}>
                    {t.review.more}
                  </button>
                  <Link className="btn" to="/">
                    {t.common.backToToday}
                  </Link>
                </div>
              </div>
            </div>
          </Sheet>
        ) : (
          <Sheet title={doneCount > 0 ? t.review.doneTitle(doneCount) : t.review.emptyTitle} id="review-empty">
            {/* 做完了：澆水壺在澆水；本來就沒有要複習的：澆水壺放在一旁 */}
            <div className="sheet-empty sheet-empty-art">
              <SpotArt spot={doneCount > 0 ? 'watered' : 'watering'} />
              <div>
                <p>
                  {progress.size === 0
                    ? t.review.emptyFirstRun
                    : nextDue
                      ? t.review.nextDue(fmt.day(nextDue), t.date.relative(diffDays(day, nextDue)))
                      : t.review.nothingDue}
                </p>
                <div className="btn-row" style={{ marginTop: 12 }}>
                  {next && <NextStepLink step={next} />}
                  <Link className="btn" to="/">
                    {t.common.backToToday}
                  </Link>
                  {!next && (
                    <Link className="btn" to="/mock">
                      {t.review.doMock}
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </Sheet>
        )}
        {loaded && queue.length > 1 && (
          <ReviewQueue
            queue={queue}
            progress={progress}
            today={day}
            onPick={(id) => {
              setPicked(id);
              window.scrollTo({ top: 0 });
            }}
          />
        )}
        {loaded && progress.size > 0 && <ReviewForecast days={forecast} cap={cap} />}
      </div>
    </div>
  );
}

/** 接下來的題目：看得到還有哪幾題、各剩多少機率記得、逾期多久，點一題就先做它 */
function ReviewQueue({
  queue,
  progress,
  today,
  onPick,
}: {
  queue: Problem[];
  progress: ReadonlyMap<number, ProgressRecord>;
  today: string;
  onPick: (id: number) => void;
}) {
  const { t } = useI18n();
  return (
    <Sheet title={t.review.queueTitle(queue.length)} id="review-queue" info={t.review.queueHint}>
      <ol className="rows review-queue">
        {queue.map((p, i) => {
          const state = progress.get(p.id)!;
          const recall = recallOn(state, today);
          return (
            <li key={p.id}>
              <button type="button" className="review-queue-item" aria-current={i === 0 || undefined} onClick={() => onPick(p.id)}>
                <span className="review-queue-title">
                  {p.id}. {p.title}
                </span>
                <DifficultyTag difficulty={p.difficulty} />
                {needsRewrite(state) && <span className="chip chip-rewrite">{t.common.rewriteTag}</span>}
                {recall !== undefined && (
                  <span className="review-queue-meta" title={t.common.recallChance(recallPercent(recall))}>
                    {t.row.recallTag(recallPercent(recall))}
                  </span>
                )}
                {dueState(state, today) === 'confirm' ? (
                  <span className="review-queue-meta">{t.review.confirmTag}</span>
                ) : (
                  state.due < today && <span className="review-queue-meta">{t.date.relative(diffDays(today, state.due))}</span>
                )}
                {i === 0 && <span className="review-queue-now">{t.review.current}</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </Sheet>
  );
}

// 重寫的三步，畫成三格小圖（24×24、線條 1.8，跟導覽列的圖示一樣）
const REWRITE_ICONS = {
  // 劃掉的眼睛：不看筆記
  noNotes: (
    <path d="M3 3l18 18M10.6 6.1A9.4 9.4 0 0 1 12 6c5 0 8.5 4.5 9.5 6-.5.8-1.6 2.2-3.2 3.5M6.6 7.6C4.6 8.9 3.2 10.8 2.5 12c1 1.5 4.5 6 9.5 6 1.6 0 3-.4 4.2-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2" />
  ),
  // 程式碼的角括號：從頭寫到通過
  write: <path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" />,
  // 燈泡：照用了多少提示評分
  rate: <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3Z" />,
} as const;

/** 上次靠提示或解答的題：不看筆記 → 從頭寫到通過 → 照用了多少提示評分 */
function RewriteSteps() {
  const { t } = useI18n();
  return (
    <ol className="rewrite-steps">
      {(Object.keys(REWRITE_ICONS) as (keyof typeof REWRITE_ICONS)[]).map((step) => (
        <li key={step}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            {REWRITE_ICONS[step]}
          </svg>
          <span>{t.review.rewriteSteps[step]}</span>
        </li>
      ))}
    </ol>
  );
}

interface ReviewCardProps {
  problem: Problem;
  progress: ProgressRecord;
  remaining: number;
  doneCount: number;
  today: string;
  onRated: () => void;
  onSkip: () => void;
}

function ReviewCard({ problem, progress, remaining, doneCount, today, onRated, onSkip }: ReviewCardProps) {
  const { t, fmt, locale } = useI18n();
  const note = useNote(problem.id);
  const retention = retentionOf(useSettings());
  const recall = recallOn(progress, today);
  const toast = useToast();
  const [showPattern, setShowPattern] = useState(false);
  const [revealed, setRevealed] = useState(false);
  // 打開筆記時還沒有核心思路：剛回想完最適合寫一句，直接在這裡寫（打開那一刻決定，打字時欄位不會不見）
  const [askIdea, setAskIdea] = useState(false);
  const [saving, setSaving] = useState(false);
  // 上次靠提示或解答的題目先請你重寫；按「只回想就好」才換回一般的回想
  const [recallOnly, setRecallOnly] = useState(false);
  const rewrite = needsRewrite(progress) && !recallOnly;

  async function rate(rating: Rating) {
    if (saving) return;
    setSaving(true);
    // 這裡的評分都是只回想（要重寫的會去計時練習）：記下來，征服只算真的寫出來的那次
    const record = await recordAttempt(problem.id, rating, { mode: 'review', recalled: true });
    toast(t.review.rated(problem.title, fmt.day(record.due)));
    onRated();
  }

  return (
    <section className="sheet review-card" aria-labelledby="review-title">
      <p className="review-progress">
        {t.review.remaining(remaining)}
        {doneCount > 0 && t.review.doneCount(doneCount)}
        {dueState(progress, today) === 'confirm'
          ? t.review.thisConfirm
          : progress.due < today && t.review.thisOverdue(t.date.relative(diffDays(today, progress.due)))}
      </p>
      <h2 className="review-title" id="review-title">
        <span className="marked">
          {problem.id}. {problem.title}
        </span>
      </h2>
      <div className="detail-meta">
        <DifficultyTag difficulty={problem.difficulty} />
        {showPattern ? (
          <span>{getPattern(problem.pattern, locale).name}</span>
        ) : (
          <button className="btn btn-quiet btn-small" onClick={() => setShowPattern(true)}>
            {t.common.showPattern}
          </button>
        )}
        <span>{t.common.lastResult(lastResultLabel(t, progress))}</span>
        {/* 跟今天頁的小框同一種說法：記得 N%，完整的句子在滑鼠移上去的說明 */}
        {recall !== undefined && <span title={t.common.recallChance(recallPercent(recall))}>{t.row.recallTag(recallPercent(recall))}</span>}
        <Link to={`/problems/${problem.id}`}>{t.review.details}</Link>
      </div>

      {rewrite ? (
        <div className="review-step review-rewrite">
          <h3>{t.review.rewriteTitle}</h3>
          <RewriteSteps />
          <div className="btn-row" style={{ marginTop: 16 }}>
            <Link className="btn btn-primary" to={`/practice/${problem.id}`}>
              {t.review.rewriteStart}
            </Link>
            <button className="btn" onClick={() => setRecallOnly(true)}>
              {t.review.recallInstead}
            </button>
            <button className="btn btn-quiet" onClick={onSkip}>
              {t.review.skip}
            </button>
          </div>
        </div>
      ) : (
        <div className="review-step">
          <h3>{t.review.recallTitle}</h3>
          <ul className="bullets">
            <li>{t.review.recall.pattern}</li>
            <li>
              {t.review.recall.explain}
              {/* 「用英文說出來」旁邊就能開口講：計時、可以請 AI 回饋，存好就回到這裡看筆記、評分 */}
              {!revealed && (
                <>
                  {' '}
                  <Link className="btn btn-small recall-explain" to={`/mock?problem=${problem.id}&kind=explain&from=review`}>
                    <MicIcon />
                    {t.review.explainNow}
                  </Link>
                </>
              )}
            </li>
            <li>{t.review.recall.edges}</li>
          </ul>
          {!revealed && (
            <div className="btn-row" style={{ marginTop: 16 }}>
              <button
                className="btn btn-primary"
                onClick={() => {
                  setAskIdea(!note?.idea);
                  setRevealed(true);
                }}
              >
                {t.review.reveal}
              </button>
              <Link className="btn" to={`/practice/${problem.id}`}>
                {t.review.redo}
              </Link>
              <button className="btn btn-quiet" onClick={onSkip}>
                {t.review.skip}
              </button>
            </div>
          )}
        </div>
      )}

      {revealed && (
        <>
          <div className="review-step">
            <h3>{t.review.notesTitle}</h3>
            <div className="stack" style={{ gap: 14 }}>
              {askIdea ? <IdeaField problemId={problem.id} /> : note?.idea && <p className="prose-block">{note.idea}</p>}
              {note?.explanation && (
                <p className="prose-block" lang="en">
                  {note.explanation}
                </p>
              )}
              {(note?.time || note?.space) && (
                <p className="sheet-note">{t.review.complexity(note.time || t.common.notFilled, note.space || t.common.notFilled)}</p>
              )}
              {note?.pitfalls && <p className="prose-block">{t.review.pitfalls(note.pitfalls)}</p>}
              {note?.code && (
                <details>
                  <summary>{t.review.showCode(languageLabel(note.language))}</summary>
                  <pre className="code-block" style={{ marginTop: 8 }}>
                    <code>{note.code}</code>
                  </pre>
                </details>
              )}
            </div>
          </div>

          <StuckNotes problemId={problem.id} />

          <div className="review-step">
            <ReferenceExplanation problemId={problem.id} />
          </div>

          <div className="review-step">
            <h3>{t.review.rateTitle}</h3>
            <div className="rating-grid">
              {RATINGS.map((r) => (
                <button key={r} className="rating-option" disabled={saving} onClick={() => void rate(r)}>
                  <span className="rating-label">{t.review.recallRatings[r].label}</span>
                  <span className="rating-detail">{t.review.recallRatings[r].detail}</span>
                  <span className="rating-next">{t.common.reviewIn(schedule(progress, r, today, 0, retention).interval)}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/** 複習時寫一句核心思路：自動存進這題的筆記（跟題目頁的同一個欄位） */
function IdeaField({ problemId }: { problemId: number }) {
  const { t } = useI18n();
  const [idea, setIdea] = useState('');
  const status = useAutosave(idea, (value) => saveNote(problemId, { idea: value.trim() }));
  return (
    <div className="field">
      <label className="field-label" htmlFor="review-idea">
        {t.detail.idea}
      </label>
      <input
        id="review-idea"
        className="input"
        value={idea}
        onChange={(e) => setIdea(e.target.value)}
        placeholder={t.detail.ideaPlaceholder}
        aria-describedby="review-idea-hint"
      />
      <span className="field-hint" id="review-idea-hint">
        {t.review.ideaHint} <SaveStatus status={status} />
      </span>
    </div>
  );
}
