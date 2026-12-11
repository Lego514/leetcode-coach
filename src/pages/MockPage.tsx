import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { FeedbackView } from '../components/AiFeedbackPanel';
import { ChatReply } from '../components/ChatPromptPanel';
import { FollowUpResult } from '../components/FollowUpPanel';
import { BlobAudio } from '../components/BlobAudio';
import { HintPanel } from '../components/HintPanel';
import { MockReview, type SessionResult } from '../components/MockReview';
import { MockSetup, type Session } from '../components/MockSetup';
import { LeaveGuard } from '../components/LeaveGuard';
import { StepFields, useStepNotes } from '../components/SolvingSteps';
import { SaveStatus } from '../components/autosave';
import { useToast } from '../components/toast';
import { AgainIcon, DifficultyTag, Dialog, LeetCodeLink, PageHead, PlayPauseIcon, Sheet } from '../components/ui';
import { EXPLAIN_CHECKS, EXPLANATION_SCAFFOLD, INTERVIEW_STEPS } from '../data/interview';
import { getPattern } from '../data/patterns';
import { useI18n } from '../i18n';
import { rich } from '../i18n/rich';
import { formatDuration } from '../lib/dates';
import { transcriptStats } from '../lib/transcript';
import { HINT_LEVELS } from '../lib/practice';
import { useRecorder, useStopwatch } from '../lib/session';
import { useSpeechTranscript } from '../lib/speech';
import { deleteMock } from '../store/actions';
import type { MockRecord } from '../store/db';
import { useCatalog, useMocks, useProgressMap } from '../store/queries';

type Phase =
  | { name: 'setup' }
  | { name: 'running'; session: Session }
  | { name: 'review'; session: Session; result: SessionResult };

/** 連結的 from=…：做完回到哪一頁 */
const RETURN_PAGES: Partial<Record<string, string>> = { review: '/review', today: '/' };

export function MockPage() {
  const { t } = useI18n();
  const { progress, loaded: progressLoaded } = useProgressMap();
  const [phase, setPhaseState] = useState<Phase>({ name: 'setup' });
  // 設定、計時、檢討是同一頁換內容，不是換頁：換的時候自己捲回最上面，不然會停在剛才按「開始計時」的地方，看不到抽到哪一題
  function setPhase(next: Phase) {
    setPhaseState(next);
    window.scrollTo({ top: 0 });
  }
  const navigate = useNavigate();
  // 從複習頁按「現在講一次」來的：存好（或放棄）之後回複習頁，繼續看筆記、評分；
  // 從今天頁「講一次就已熟練」來的回今天頁
  const [params] = useSearchParams();
  const returnTo = RETURN_PAGES[params.get('from') ?? ''];
  const [finished, setFinished] = useState(false);

  // 等離開保護卸載之後再回上一頁
  useEffect(() => {
    if (!finished || !returnTo) return;
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate(returnTo, { replace: true });
  }, [finished, returnTo, navigate]);

  function done() {
    setPhase({ name: 'setup' });
    if (returnTo) setFinished(true);
  }

  return (
    <div className={phase.name === 'setup' ? 'page' : 'page page-wide'}>
      {phase.name === 'setup' && (
        <>
          <PageHead title={t.mock.title} lede={t.mock.lede} info={t.mock.info} />
          <div className="stack">
            {/* 紀錄的「再講一次」連到同一頁、只換網址參數：用 key 讓設定照新的參數重來。
                還沒選過類型時，做過題就先講解練習（空的紀錄也這樣建議），一題都沒做過沒東西可講才是完整模擬；
                讀到紀錄才放，預設才不會一開始是完整模擬、接著又換 */}
            {progressLoaded && (
              <MockSetup
                key={params.toString()}
                defaultKind={progress.size > 0 ? 'explain' : 'full'}
                onStart={(session) => setPhase({ name: 'running', session })}
              />
            )}
            <MockHistory />
          </div>
        </>
      )}
      {phase.name === 'running' && (
        <MockSession
          session={phase.session}
          leaveTo={returnTo ?? '/'}
          onFinish={(result) => setPhase({ name: 'review', session: phase.session, result })}
        />
      )}
      {phase.name === 'review' && (
        <MockReview session={phase.session} result={phase.result} onDone={done} />
      )}

      {phase.name !== 'setup' && (
        <LeaveGuard
          title={t.leave.mockTitle}
          message={t.leave.mockMessage}
          leaveLabel={t.leave.mockLeave}
        />
      )}
    </div>
  );
}

/* ---------- 進行中 ---------- */

function MockSession({
  session,
  leaveTo,
  onFinish,
}: {
  session: Session;
  /** 手機上的「離開」換到哪一頁（離開前照樣先確認） */
  leaveTo: string;
  onFinish: (result: SessionResult) => void;
}) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const { elapsedSec, running, start, pause } = useStopwatch();
  const recorder = useRecorder();
  const { start: startRecording, pause: pauseRecording, resume: resumeRecording, stop: stopRecording } = recorder;
  const speech = useSpeechTranscript();
  const { start: startSpeech, pause: pauseSpeech, resume: resumeSpeech, stop: stopSpeech } = speech;
  const [done, setDone] = useState<string[]>([]);
  const [openStep, setOpenStep] = useState(0);
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [hints, setHints] = useState(0);
  const [sawSolution, setSawSolution] = useState(false);
  const [finishing, setFinishing] = useState(false);
  // 用打字的講解：邊看講解的架構邊打
  const [typedText, setTypedText] = useState('');
  const typedRef = useRef<HTMLTextAreaElement>(null);
  const started = useRef(false);
  const { problem } = session;
  // 每一步除了打勾，也可以寫一句自己的想法，存進這題的筆記
  const stepNotes = useStepNotes(problem.id);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    start();
    if (session.withAudio) void startRecording();
    if (session.withTranscript) startSpeech();
  }, [start, startRecording, startSpeech, session.withAudio, session.withTranscript]);

  function togglePause() {
    if (running) {
      pause();
      pauseRecording();
      pauseSpeech();
    } else {
      start();
      resumeRecording();
      resumeSpeech();
    }
  }

  async function finish() {
    if (finishing) return;
    setFinishing(true);
    const ms = pause();
    const [audio, transcript] = await Promise.all([
      stopRecording(),
      session.typed ? Promise.resolve(typedText) : session.withTranscript ? stopSpeech() : Promise.resolve(null),
    ]);
    const steps =
      session.kind === 'full' ? done : EXPLAIN_CHECKS.filter((c) => checks[`explain:${c}`]);
    onFinish({ usedSec: Math.round(ms / 1000), steps, audio, transcript, hints, sawSolution });
  }

  function completeStep(index: number) {
    const nextDone = [...done, INTERVIEW_STEPS[index].id];
    setDone(nextDone);
    const next = INTERVIEW_STEPS.findIndex((s, i) => i > index && !nextDone.includes(s.id));
    const fallback = INTERVIEW_STEPS.findIndex((s) => !nextDone.includes(s.id));
    setOpenStep(next !== -1 ? next : fallback);
  }

  const toggleCheck = (key: string) => setChecks((c) => ({ ...c, [key]: !c[key] }));
  const limit = session.limitSec;
  const over = elapsedSec > limit;
  const currentStep = INTERVIEW_STEPS.findIndex((s) => !done.includes(s.id));

  return (
    <>
      <PageHead title={`${problem.id}. ${problem.title}`}>
        <div className="detail-meta">
          <span className="chip">{t.mock.kinds[session.kind]}</span>
          <DifficultyTag difficulty={problem.difficulty} />
          {session.kind === 'explain' && <span>{getPattern(problem.pattern, locale).name}</span>}
          {problem.premium && <span>{t.common.premium}</span>}
          <LeetCodeLink slug={problem.slug}>{t.mock.openProblem}</LeetCodeLink>
        </div>
      </PageHead>

      <div className="mock-layout mock-running">
        <div className="stack">
          <section className="sheet sheet-body" aria-label={t.common.timer}>
            <div className="timer">
              <span className="timer-value" data-over={over}>
                {formatDuration(elapsedSec)}
              </span>
              <span className="timer-limit">
                {over ? t.mock.over(formatDuration(elapsedSec - limit)) : t.mock.left(formatDuration(limit - elapsedSec))}
                {!running && !finishing && t.mock.paused}
              </span>
            </div>
            <div
              className="timer-track"
              role="progressbar"
              aria-label={t.common.elapsed}
              aria-valuemin={0}
              aria-valuemax={limit}
              aria-valuenow={Math.min(elapsedSec, limit)}
            >
              <div className="timer-fill" data-over={over} style={{ width: `${Math.min(100, (elapsedSec / limit) * 100)}%` }} />
            </div>
            <p className="visually-hidden" aria-live="assertive">
              {over ? t.mock.timeUp : ''}
            </p>
            <div className="btn-row" style={{ marginTop: 16 }}>
              <button className="btn" onClick={togglePause} disabled={finishing}>
                <PlayPauseIcon running={running} />
                {running ? t.common.pause : t.mock.resume}
              </button>
              <button className="btn btn-primary" onClick={() => void finish()} disabled={finishing}>
                {t.mock.finish}
              </button>
              {/* 手機上計時時收起了分頁列（styles.css 的 .mock-running），跟練習頁一樣留一個離開的按鈕 */}
              <button type="button" className="btn btn-quiet practice-leave" onClick={() => navigate(leaveTo)} disabled={finishing}>
                {t.practice.leave}
              </button>
            </div>
          </section>

          {session.typed && (
            <Sheet
              title={t.mock.typedTitle}
              id="typed-explanation"
              note={t.mock.typedWords(transcriptStats(typedText, 0).words)}
              actions={
                // 手機上鍵盤一出來就看不到下面的架構：把五句的開頭放進輸入框，在裡面接著打
                !typedText && (
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => {
                      setTypedText(EXPLANATION_SCAFFOLD);
                      typedRef.current?.focus();
                    }}
                  >
                    {t.detail.insertScaffold}
                  </button>
                )
              }
            >
              <div className="sheet-body">
                <label className="visually-hidden" htmlFor="typed-input">
                  {t.mock.typedLabel}
                </label>
                <textarea
                  ref={typedRef}
                  id="typed-input"
                  className="textarea"
                  rows={10}
                  lang="en"
                  autoFocus
                  value={typedText}
                  placeholder={t.mock.typedPlaceholder}
                  onChange={(e) => setTypedText(e.target.value)}
                />
              </div>
            </Sheet>
          )}

          {session.kind === 'full' ? (
            <Sheet
              title={t.mock.stepsTitle}
              id="steps"
              note={t.mock.stepsProgress(done.length, INTERVIEW_STEPS.length)}
              actions={stepNotes.edited ? <SaveStatus status={stepNotes.status} /> : undefined}
            >
              <ol className="steps">
                {INTERVIEW_STEPS.map((step, i) => {
                  const state = done.includes(step.id) ? 'done' : i === currentStep ? 'current' : 'todo';
                  const open = openStep === i;
                  const text = t.interview.steps[step.id];
                  return (
                    <li key={step.id} className="step" data-state={state}>
                      <span className="step-index" aria-hidden>
                        {i + 1}
                      </span>
                      <div className="step-head">
                        <button
                          type="button"
                          className="btn btn-quiet btn-small"
                          style={{ padding: '0 4px', marginLeft: -4 }}
                          aria-expanded={open}
                          onClick={() => setOpenStep(open ? -1 : i)}
                        >
                          <span className="step-name">
                            {text.name}
                            {locale !== 'en' && <span lang="en">{step.english}</span>}
                          </span>
                        </button>
                        {state === 'done' && <span className="sheet-note">{t.mock.stepDone}</span>}
                      </div>
                      {open && (
                        <div className="step-body">
                          <p className="step-goal">{text.goal}</p>
                          <ul className="checklist">
                            {text.checks.map((c, j) => {
                              const key = `${step.id}:${j}`;
                              return (
                                <li key={key}>
                                  <input id={key} type="checkbox" checked={!!checks[key]} onChange={() => toggleCheck(key)} />
                                  <label htmlFor={key}>{c}</label>
                                </li>
                              );
                            })}
                          </ul>
                          <StepFields step={step.id} state={stepNotes} />
                          <ul className="phrase-list">
                            {step.phrases.map((ph) => (
                              <li key={ph.en}>
                                <p className="phrase-en" lang="en">
                                  {ph.en}
                                </p>
                                {locale === 'zh-TW' && <p className="phrase-zh">{ph.zh}</p>}
                              </li>
                            ))}
                          </ul>
                          {state !== 'done' && (
                            <div>
                              <button className="btn btn-primary btn-small" onClick={() => completeStep(i)}>
                                {t.mock.completeStep}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </Sheet>
          ) : (
            <>
              {/* 用打字的時候架構放在右邊，跟打字的框並排；用說的時候放這裡 */}
              {!session.typed && <ExplainScaffold />}
              <Sheet title={t.mock.checksTitle} id="explain-checks">
                <ul className="sheet-body checklist stack" style={{ gap: 8 }}>
                  {EXPLAIN_CHECKS.map((c) => {
                    const key = `explain:${c}`;
                    return (
                      <li key={key}>
                        <input id={key} type="checkbox" checked={!!checks[key]} onChange={() => toggleCheck(key)} />
                        <label htmlFor={key}>{t.interview.explainChecks[c]}</label>
                      </li>
                    );
                  })}
                </ul>
              </Sheet>
            </>
          )}
        </div>

        <div className="stack">
          {session.typed && <ExplainScaffold />}
          {session.kind === 'full' && (
            <HintPanel
              problem={problem}
              used={hints}
              sawSolution={sawSolution}
              onReveal={() => setHints((n) => Math.min(HINT_LEVELS, n + 1))}
              onRevealTo={(level) => setHints((n) => Math.min(HINT_LEVELS, Math.max(n, level)))}
              onSolution={() => setSawSolution(true)}
            />
          )}
          {!session.typed && (
            <Sheet title={t.mock.recordingTitle} id="recording">
              <div className="sheet-body">
                {recorder.state === 'recording' && (
                  <p style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="rec-dot" aria-hidden /> {t.mock.recording}
                  </p>
                )}
                {recorder.state === 'paused' && <p>{t.mock.recordingPaused}</p>}
                {recorder.state === 'idle' &&
                  (recorder.error ? (
                    <p className="form-error">{t.errors.recorder[recorder.error]}</p>
                  ) : (
                    <p className="sheet-note">{session.withAudio ? t.mock.openingMic : t.mock.noRecording}</p>
                  ))}
              </div>
            </Sheet>
          )}
          {session.withTranscript && (
            <Sheet
              title={t.mock.transcriptTitle}
              id="transcript"
              note={
                speech.state === 'listening' ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span className="rec-dot" aria-hidden /> {t.mock.transcriptListening}
                  </span>
                ) : speech.state === 'paused' ? (
                  t.mock.transcriptPaused
                ) : undefined
              }
            >
              <div className="sheet-body stack" style={{ gap: 10 }}>
                {speech.error && <p className="form-error">{t.errors.speech[speech.error]}</p>}
                {speech.finalText || speech.interim ? (
                  <p className="prose-block transcript-live" lang="en">
                    {speech.finalText}
                    {speech.interim && <span className="transcript-interim"> {speech.interim}</span>}
                  </p>
                ) : (
                  !speech.error && <p className="sheet-note">{t.mock.transcriptWaiting}</p>
                )}
              </div>
            </Sheet>
          )}
          {/* 放聲思考是講話的技巧，用打字的時候不放 */}
          {!session.typed && (
            <Sheet title={t.mock.tipsTitle} id="tips">
              <ul className="sheet-body bullets">
                {t.interview.tips.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </Sheet>
          )}
          <p className="sheet-note">
            {rich(t.mock.morePhrases, {
              link: (text) => (
                <Link to="/phrases" target="_blank">
                  {text}
                </Link>
              ),
            })}
          </p>
        </div>
      </div>
    </>
  );
}

/** 講解一題的五行架構（英文開頭句） */
function ExplainScaffold() {
  const { t } = useI18n();
  return (
    <Sheet title={t.mock.scaffoldTitle} id="scaffold" info={t.mock.scaffoldNote}>
      <pre className="sheet-body prose-block explain-scaffold" lang="en" style={{ margin: 0, fontFamily: 'inherit' }}>
        {EXPLANATION_SCAFFOLD}
      </pre>
    </Sheet>
  );
}

/* ---------- 紀錄 ---------- */

function MockHistory() {
  const { t, fmt } = useI18n();
  const mocks = useMocks();
  const catalog = useCatalog();
  const toast = useToast();
  const [pendingDelete, setPendingDelete] = useState<MockRecord | null>(null);

  if (!mocks) return null;

  return (
    <Sheet
      title={t.mock.historyTitle}
      count={mocks.length}
      id="mock-history"
      actions={
        // 做完講解練習，到進度頁看講解能力的曲線
        mocks.length > 0 && (
          <Link className="btn btn-small" to="/progress#explain-progress">
            {t.mock.seeProgress}
          </Link>
        )
      }
    >
      {mocks.length === 0 ? (
        <p className="sheet-empty">{t.mock.historyEmpty}</p>
      ) : (
        <ul className="rows">
          {mocks.map((m) => {
            const p = catalog.byId.get(m.problemId);
            const clarity = m.clarity ? (m.typed ? t.interview.clarityTyped : t.interview.clarity)[m.clarity] : undefined;
            const total = m.kind === 'full' ? INTERVIEW_STEPS.length : EXPLAIN_CHECKS.length;
            return (
              <li key={m.id} className="sheet-body stack" style={{ gap: 8 }}>
                <div className="btn-row" style={{ justifyContent: 'space-between' }}>
                  <div className="problem-title">
                    <span className="problem-num">{m.problemId}</span>
                    <Link to={`/problems/${m.problemId}`}>{p?.title ?? t.mock.deletedProblem}</Link>
                  </div>
                  <div className="btn-row">
                    {p && (
                      // 同一題再練一次：設定頁帶好題目和類型，捲回最上面
                      <Link className="btn btn-small" to={`/mock?problem=${m.problemId}&kind=${m.kind}`}>
                        <AgainIcon />
                        {t.mock.again[m.kind]}
                      </Link>
                    )}
                    <button className="btn btn-quiet btn-small" onClick={() => setPendingDelete(m)}>
                      {t.common.delete}
                    </button>
                  </div>
                </div>
                <div className="problem-meta">
                  <span className="chip">{t.mock.kinds[m.kind]}</span>
                  {m.board && <span className="chip">{t.mock.onBoard}</span>}
                  {m.typed && <span className="chip">{t.mock.typedTag}</span>}
                  <span>{fmt.day(m.day)}</span>
                  <span>{t.mock.usedOfLimit(formatDuration(m.usedSec), formatDuration(m.limitSec))}</span>
                  <span>
                    {m.kind === 'full' ? t.mock.stepsCount(m.steps.length, total) : t.mock.pointsCount(m.steps.length, total)}
                  </span>
                  {m.rating && <span>{t.ratings[m.rating].label}</span>}
                  {m.hints ? <span>{t.mock.hintsCount(m.hints)}</span> : null}
                  {clarity && <span>{clarity.label}</span>}
                </div>
                {m.reflection && <p className="prose-block">{m.reflection}</p>}
                {m.transcript && (
                  <details>
                    <summary>{m.typed ? t.mock.showTyped : t.mock.showTranscript}</summary>
                    <p className="prose-block" lang="en" style={{ marginTop: 8 }}>
                      {m.transcript}
                    </p>
                  </details>
                )}
                {m.feedback && (
                  <details>
                    <summary>{t.mock.showFeedback}</summary>
                    <div style={{ marginTop: 8 }}>
                      <FeedbackView feedback={m.feedback} />
                    </div>
                  </details>
                )}
                {m.followUp && m.followUp.items.length > 0 && (
                  <details>
                    <summary>{t.followUp.showInHistory(m.followUp.items.length)}</summary>
                    <div style={{ marginTop: 8 }}>
                      <FollowUpResult record={m.followUp} />
                    </div>
                  </details>
                )}
                {m.chatReply && <ChatReply text={m.chatReply} />}
                {m.audio && <MockAudio blob={m.audio} />}
              </li>
            );
          })}
        </ul>
      )}
      <Dialog
        open={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title={t.mock.deleteTitle}
        footer={
          <>
            <button className="btn btn-quiet" onClick={() => setPendingDelete(null)}>
              {t.common.cancel}
            </button>
            <button
              className="btn btn-danger"
              onClick={async () => {
                if (pendingDelete?.id !== undefined) await deleteMock(pendingDelete.id);
                setPendingDelete(null);
                toast(t.mock.recordDeleted);
              }}
            >
              {t.mock.deleteRecord}
            </button>
          </>
        }
      >
        <p>{t.mock.deleteBody}</p>
      </Dialog>
    </Sheet>
  );
}

function MockAudio({ blob }: { blob: Blob }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  if (open) return <BlobAudio blob={blob} autoPlay />;
  return (
    <div>
      <button className="btn btn-small" onClick={() => setOpen(true)}>
        {t.mock.playRecording}
      </button>
    </div>
  );
}
