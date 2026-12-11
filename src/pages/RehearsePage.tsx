import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { BEHAVIORAL_POINTS, type BehavioralPoint } from '../../shared/constants';
import type { BehavioralFeedback } from '../../shared/protocol';
import { BehavioralFeedbackPanel } from '../components/BehavioralFeedback';
import { ChatPromptPanel } from '../components/ChatPromptPanel';
import { LeaveGuard } from '../components/LeaveGuard';
import { BlobAudio } from '../components/BlobAudio';
import { useToast } from '../components/toast';
import { ClockIcon, KeyboardIcon, RecordIcon, TranscriptIcon } from '../components/SetupIcons';
import { ChevronDownIcon, MicIcon, PageHead, PlayPauseIcon, Sheet } from '../components/ui';
import {
  BEHAVIORAL_QUESTIONS,
  BEHAVIORAL_THEMES,
  STAR_PARTS,
  STAR_PHRASES,
  type BehavioralQuestion,
  type BehavioralTheme,
} from '../data/behavioral';
import { useI18n } from '../i18n';
import { behavioralChatPrompt } from '../lib/chatPrompts';
import { formatDuration, toDay } from '../lib/dates';
import { useRecorder, useStopwatch } from '../lib/session';
import { speechSupported, useSpeechTranscript } from '../lib/speech';
import { drawQuestion, pronounCounts } from '../lib/stories';
import { transcriptStats } from '../lib/transcript';
import { saveRehearsal } from '../store/actions';
import { lastExplainHow, lastTranscriptChoice, rememberExplainHow, rememberTranscriptChoice, type ExplainHow } from '../store/mockPrefs';
import type { Clarity, StoryRecord } from '../store/db';
import { useStories } from '../store/queries';

/** 抓 1.5 到 2.5 分鐘；超過 2.5 分鐘標成超時 */
const LIMIT_SEC = 150;
/** 用打字回答比講的慢：抓 5 分鐘（跟講解練習打字一樣） */
const TYPED_LIMIT_SEC = 300;

interface Setup {
  question: BehavioralQuestion;
  story: StoryRecord | null;
  withAudio: boolean;
  withTranscript: boolean;
  /** 用打字代替講出來（不方便出聲的時候）：不錄音、不開語音辨識 */
  typed: boolean;
  startedAt: string;
}

const limitOf = (setup: Pick<Setup, 'typed'>) => (setup.typed ? TYPED_LIMIT_SEC : LIMIT_SEC);

interface Spoken {
  usedSec: number;
  audio: Blob | null;
  transcript: string | null;
}

/** 練習講一題行為面試：抽題、選故事、計時用英文講，講完看逐字稿、自評和 AI 回饋 */
export function RehearsePage() {
  const { t } = useI18n();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [spoken, setSpoken] = useState<Spoken | null>(null);
  // 設定、回答、檢討是同一頁換內容：換的時候捲回最上面（跟模擬面試一樣）
  function start(next: Setup) {
    setSetup(next);
    window.scrollTo({ top: 0 });
  }
  function finish(next: Spoken) {
    setSpoken(next);
    window.scrollTo({ top: 0 });
  }
  if (!setup) return <RehearseSetup onStart={start} />;
  if (!spoken)
    return (
      <>
        <RehearseSession key={setup.startedAt} setup={setup} onFinish={finish} />
        {/* 回答到一半換頁（手機上的「離開」、側邊欄）先確認 */}
        <LeaveGuard title={t.leave.rehearseTitle} message={t.leave.rehearseMessage} leaveLabel={t.leave.mockLeave} />
      </>
    );
  return (
    <RehearseReview
      setup={setup}
      spoken={spoken}
      onAgain={() => {
        setSpoken(null);
        setSetup(null);
        window.scrollTo({ top: 0 });
      }}
    />
  );
}

/** 這個主題的題目；'all' 是全部 */
const questionsOf = (theme: BehavioralTheme | 'all') => BEHAVIORAL_QUESTIONS.filter((q) => theme === 'all' || q.theme === theme);

/**
 * 從別的地方直接開始練（/stories/practice?question=…、?story=…&theme=…）：
 * 常見題目的「練這題」帶題目，故事頁的「用這個故事練」帶故事和它的主題。認不得的參數就當沒帶
 */
function linkedPractice(params: URLSearchParams): { question?: BehavioralQuestion; theme: BehavioralTheme | 'all'; storyId: string | null } {
  const question = BEHAVIORAL_QUESTIONS.find((q) => q.id === params.get('question'));
  const theme = question?.theme ?? BEHAVIORAL_THEMES.find((th) => th === params.get('theme')) ?? 'all';
  return { question, theme, storyId: params.get('story') || null };
}

function RehearseSetup({ onStart }: { onStart: (setup: Setup) => void }) {
  const { t, locale } = useI18n();
  const r = t.rehearse;
  const stories = useStories();
  const [params] = useSearchParams();
  const [linked] = useState(() => linkedPractice(params));
  const [theme, setTheme] = useState<BehavioralTheme | 'all'>(linked.theme);
  const [question, setQuestion] = useState<BehavioralQuestion | undefined>(() => linked.question ?? drawQuestion(questionsOf(linked.theme)));
  const [storyId, setStoryId] = useState<string | null>(linked.storyId);
  const [withAudio, setWithAudio] = useState(true);
  // 跟模擬面試一樣預設不開（Chrome 會把聲音送到 Google 轉文字，要自己決定），也記住同一個選擇
  const [withTranscript, setWithTranscript] = useState(lastTranscriptChoice);
  // 用說的還是打字：跟講解練習記住同一個（不方便出聲的地方，兩種練習都一樣）
  const [how, setHow] = useState<ExplainHow>(lastExplainHow);
  const [adjusting, setAdjusting] = useState(false);
  const typed = how === 'type';
  const canTranscribe = speechSupported();
  const transcriptOn = canTranscribe && withTranscript;
  const s = t.mock.summary;

  // 換一題時故事回到預設（這一題主題的第一個）；從故事頁來的，留著那個故事
  const draw = (next: BehavioralTheme | 'all', previous?: string) => {
    setQuestion(drawQuestion(questionsOf(next), previous));
    setStoryId(linked.storyId);
  };

  // 這一題主題的故事排前面；預設選第一個。選了「不用故事」是空字串
  const matching = (stories ?? []).filter((s) => question && s.themes.includes(question.theme));
  const others = (stories ?? []).filter((s) => !matching.includes(s));
  const picked = storyId === '' || stories?.some((s) => s.id === storyId);
  const chosenId = picked && storyId !== null ? storyId : (matching[0]?.id ?? '');
  const story = stories?.find((s) => s.id === chosenId) ?? null;

  return (
    <div className="page">
      <p className="back-link">
        <Link to="/stories">← {t.stories.back}</Link>
      </p>
      <PageHead title={r.title} lede={typed ? r.ledeTyped(TYPED_LIMIT_SEC / 60) : r.lede} info={r.info} />
      <div className="stack">
        <Sheet title={r.questionTitle} id="rehearse-question">
          <div className="sheet-body stack" style={{ gap: 14 }}>
            <div className="btn-row">
              <label className="field" style={{ flex: '1 1 200px' }}>
                <span className="field-label">{r.themeLabel}</span>
                <select
                  className="input"
                  value={theme}
                  onChange={(e) => {
                    const next = e.target.value as BehavioralTheme | 'all';
                    setTheme(next);
                    draw(next);
                  }}
                >
                  <option value="all">{r.anyTheme}</option>
                  {BEHAVIORAL_THEMES.map((th) => (
                    <option key={th} value={th}>
                      {t.stories.themes[th].name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="btn" style={{ alignSelf: 'flex-end' }} onClick={() => draw(theme, question?.id)}>
                {r.drawAnother}
              </button>
            </div>
            {question && (
              <div className="rehearse-question">
                <p className="question-en" lang="en">
                  {question.en}
                </p>
                {locale === 'zh-TW' && <p className="question-zh">{question.zh}</p>}
                <p className="question-focus">
                  <span className="chip">{t.stories.themes[question.theme].name}</span>{' '}
                  {t.stories.lookingFor(locale === 'zh-TW' ? question.focus.zh : question.focus.en)}
                </p>
              </div>
            )}
          </div>
        </Sheet>

        <Sheet title={r.storyTitle} id="rehearse-story" info={r.storyNote}>
          <div className="sheet-body stack" style={{ gap: 12 }}>
            <label className="field">
              <span className="field-label">{r.storyLabel}</span>
              <select className="input" value={chosenId} onChange={(e) => setStoryId(e.target.value)}>
                {matching.length > 0 && (
                  <optgroup label={r.matchingStories}>
                    {matching.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title || t.stories.untitled}
                      </option>
                    ))}
                  </optgroup>
                )}
                {others.length > 0 && (
                  <optgroup label={r.otherStories}>
                    {others.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title || t.stories.untitled}
                      </option>
                    ))}
                  </optgroup>
                )}
                <option value="">{r.noStory}</option>
              </select>
            </label>
            {story && <StoryNotes story={story} />}
            {stories?.length === 0 && (
              <p className="sheet-note">
                <Link to="/stories">{r.writeFirst}</Link>
              </p>
            )}
          </div>
        </Sheet>

        {/* 跟模擬面試的設定一樣：一行摘要和「開始回答」，要改再打開「調整」 */}
        <Sheet title={r.setupTitle} id="rehearse-setup">
          <div className="sheet-body stack" style={{ gap: 16 }}>
            <div className="mock-summary">
              <div className="mock-summary-text">
                <ul className="mock-summary-facts" aria-label={s.label}>
                  <li>
                    <ClockIcon />
                    {typed ? s.minutes(TYPED_LIMIT_SEC / 60) : r.spokenTime}
                  </li>
                  <li>
                    {typed ? <KeyboardIcon /> : <MicIcon />}
                    {t.mock.hows[how]}
                  </li>
                  {!typed && (
                    <li data-off={!withAudio || undefined}>
                      <RecordIcon />
                      {withAudio ? s.audio.on : s.audio.off}
                    </li>
                  )}
                  {!typed && (
                    <li data-off={!transcriptOn || undefined}>
                      <TranscriptIcon />
                      {transcriptOn ? s.transcript.on : s.transcript.off}
                      {!transcriptOn && <span className="summary-aside">{s.transcript.noAi}</span>}
                    </li>
                  )}
                </ul>
              </div>
              <button
                type="button"
                className="btn btn-small btn-quiet mock-adjust-toggle fold-toggle"
                aria-expanded={adjusting}
                aria-controls="rehearse-adjust"
                onClick={() => setAdjusting((open) => !open)}
              >
                {t.mock.adjust}
                <ChevronDownIcon />
              </button>
            </div>

            <div id="rehearse-adjust" className="stack mock-adjust fold-body" style={{ gap: 16 }} hidden={!adjusting}>
              <div className="field">
                <span className="field-label" id="rehearse-how-label">
                  {t.mock.how}
                </span>
                <div className="segmented" role="group" aria-labelledby="rehearse-how-label">
                  {(['speak', 'type'] as const).map((h) => (
                    <button
                      key={h}
                      type="button"
                      aria-pressed={how === h}
                      onClick={() => {
                        setHow(h);
                        rememberExplainHow(h);
                      }}
                    >
                      {t.mock.hows[h]}
                    </button>
                  ))}
                </div>
                {typed && <span className="field-hint">{t.mock.typedHint(TYPED_LIMIT_SEC / 60)}</span>}
              </div>
              {/* 用打字的不錄音、不開語音辨識 */}
              {!typed && (
                <>
                  <label className="check">
                    <input type="checkbox" checked={withAudio} onChange={(e) => setWithAudio(e.target.checked)} />
                    {r.withAudio}
                  </label>
                  <div>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={transcriptOn}
                        disabled={!canTranscribe}
                        aria-describedby={canTranscribe ? 'rehearse-transcript-hint' : undefined}
                        onChange={(e) => {
                          setWithTranscript(e.target.checked);
                          rememberTranscriptChoice(e.target.checked);
                        }}
                      />
                      {canTranscribe ? r.withTranscript : r.noTranscript}
                      {canTranscribe && <span className="chip chip-ai">{t.mock.transcriptForAi}</span>}
                    </label>
                    {canTranscribe && (
                      <p className="field-hint" id="rehearse-transcript-hint" style={{ marginTop: 4 }}>
                        {t.mock.transcriptHint}
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="btn-row">
              <button
                type="button"
                className="btn btn-primary"
                disabled={!question}
                onClick={() =>
                  question &&
                  onStart({
                    question,
                    story,
                    withAudio: !typed && withAudio,
                    withTranscript: !typed && transcriptOn,
                    typed,
                    startedAt: new Date().toISOString(),
                  })
                }
              >
                <PlayPauseIcon running={false} />
                {r.start}
              </button>
            </div>
          </div>
        </Sheet>
      </div>
    </div>
  );
}

/** 故事的 STAR 筆記，收起來，要看再打開 */
function StoryNotes({ story, open = false }: { story: StoryRecord; open?: boolean }) {
  const { t } = useI18n();
  return (
    <details className="story-notes" open={open}>
      <summary>{t.rehearse.notes(story.title || t.stories.untitled)}</summary>
      <dl className="facts">
        {STAR_PARTS.map((part) => (
          <div key={part} style={{ display: 'contents' }}>
            <dt>{t.stories.parts[part].name}</dt>
            <dd lang="en">{story[part] || '—'}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function RehearseSession({ setup, onFinish }: { setup: Setup; onFinish: (spoken: Spoken) => void }) {
  const { t, locale } = useI18n();
  const r = t.rehearse;
  const navigate = useNavigate();
  const { elapsedSec, start, pause } = useStopwatch();
  const recorder = useRecorder();
  const { start: startRecording, stop: stopRecording } = recorder;
  const speech = useSpeechTranscript();
  const { start: startSpeech, stop: stopSpeech } = speech;
  const [finishing, setFinishing] = useState(false);
  // 用打字回答：照 STAR 的順序打出來
  const [typedText, setTypedText] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    start();
    if (setup.withAudio) void startRecording();
    if (setup.withTranscript) startSpeech();
  }, [start, startRecording, startSpeech, setup.withAudio, setup.withTranscript]);

  async function finish() {
    if (finishing) return;
    setFinishing(true);
    const ms = pause();
    const [audio, transcript] = await Promise.all([
      stopRecording(),
      setup.typed ? Promise.resolve(typedText) : setup.withTranscript ? stopSpeech() : Promise.resolve(null),
    ]);
    onFinish({ usedSec: Math.round(ms / 1000), audio, transcript });
  }

  const limit = limitOf(setup);
  const over = elapsedSec > limit;
  const live = `${speech.finalText} ${speech.interim}`.trim();
  return (
    <div className="page">
      <PageHead title={setup.typed ? r.writing : r.speaking}>
        <p className="rehearse-big-question" lang="en">
          {setup.question.en}
        </p>
        {locale === 'zh-TW' && <p className="question-zh">{setup.question.zh}</p>}
      </PageHead>
      {/* mock-running：手機上計時時收起分頁列（跟模擬面試一樣），離開用下面的按鈕 */}
      <div className="stack mock-running">
        <section className="sheet sheet-body" aria-label={t.common.timer}>
          <div className="timer">
            <span className="timer-value" data-over={over}>
              {formatDuration(elapsedSec)}
            </span>
            <span className="timer-limit">{setup.typed ? (over ? r.typedOver(limit / 60) : r.typedTarget(limit / 60)) : over ? r.over : r.target}</span>
          </div>
          <div
            className="timer-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={limit}
            aria-valuenow={Math.min(elapsedSec, limit)}
            aria-label={setup.typed ? r.typedTarget(limit / 60) : r.target}
          >
            <div className="timer-fill" data-over={over} style={{ width: `${Math.min(100, (elapsedSec / limit) * 100)}%` }} />
          </div>
          {recorder.error && <p className="form-error">{t.errors.recorder[recorder.error]}</p>}
          {speech.error && <p className="form-error">{t.errors.speech[speech.error]}</p>}
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-primary" disabled={finishing} onClick={() => void finish()}>
              {r.done}
            </button>
            {/* 換到固定的頁面，離開前照樣先確認（RehearsePage 的 LeaveGuard） */}
            <button type="button" className="btn btn-quiet practice-leave" disabled={finishing} onClick={() => navigate('/stories')}>
              {t.practice.leave}
            </button>
          </div>
        </section>
        {setup.typed && (
          <Sheet title={r.typedTitle} id="rehearse-typed" note={t.mock.typedWords(transcriptStats(typedText, 0).words)}>
            <div className="sheet-body">
              <label className="visually-hidden" htmlFor="rehearse-typed-input">
                {r.typedLabel}
              </label>
              <textarea
                id="rehearse-typed-input"
                className="textarea"
                rows={10}
                lang="en"
                autoFocus
                value={typedText}
                placeholder={STAR_PHRASES.situation[0].en}
                onChange={(e) => setTypedText(e.target.value)}
              />
            </div>
          </Sheet>
        )}
        {setup.withTranscript && (
          <Sheet title={r.liveTranscript} id="rehearse-live">
            <p className="sheet-body prose-block" lang="en" aria-live="polite">
              {live || r.listening}
            </p>
          </Sheet>
        )}
        <StarScaffold />
        {setup.story && <StoryNotes story={setup.story} />}
      </div>
    </div>
  );
}

/** 回答時一直看得到的 STAR 骨架：每一段一句英文開頭（故事頁也有同一組句子） */
function StarScaffold() {
  const { t } = useI18n();
  return (
    <Sheet title={t.rehearse.starTitle} id="rehearse-star">
      <dl className="sheet-body star-scaffold">
        {STAR_PARTS.map((part) => (
          <div key={part}>
            <dt>{t.stories.parts[part].name}</dt>
            <dd lang="en">{STAR_PHRASES[part][0].en}</dd>
          </div>
        ))}
      </dl>
    </Sheet>
  );
}

function RehearseReview({ setup, spoken, onAgain }: { setup: Setup; spoken: Spoken; onAgain: () => void }) {
  const { t, locale } = useI18n();
  const r = t.rehearse;
  const navigate = useNavigate();
  const toast = useToast();
  const [transcript, setTranscript] = useState(spoken.transcript ?? '');
  const [covered, setCovered] = useState<BehavioralPoint[]>([]);
  const [clarity, setClarity] = useState<Clarity | null>(null);
  const [feedback, setFeedback] = useState<BehavioralFeedback | null>(null);
  const [chatReply, setChatReply] = useState('');
  const [saving, setSaving] = useState(false);
  const text = transcript.trim();
  // 打字的沒有語速可講（給 0 秒就不算）
  const stats = useMemo(() => transcriptStats(text, setup.typed ? 0 : spoken.usedSec), [text, setup.typed, spoken.usedSec]);
  const pronouns = useMemo(() => pronounCounts(text), [text]);

  const toggle = (point: BehavioralPoint) =>
    setCovered((prev) => BEHAVIORAL_POINTS.filter((p) => (p === point ? !prev.includes(p) : prev.includes(p))));

  async function save() {
    setSaving(true);
    await saveRehearsal({
      questionId: setup.question.id,
      ...(setup.story ? { storyId: setup.story.id } : {}),
      day: toDay(new Date(setup.startedAt)),
      startedAt: setup.startedAt,
      limitSec: limitOf(setup),
      usedSec: spoken.usedSec,
      covered,
      ...(setup.typed ? { typed: true as const } : {}),
      ...(clarity ? { clarity } : {}),
      ...(text ? { transcript: text } : {}),
      ...(feedback ? { feedback } : {}),
      ...(chatReply.trim() ? { chatReply: chatReply.trim() } : {}),
      ...(spoken.audio ? { audio: spoken.audio } : {}),
    });
    toast(r.saved);
    navigate('/stories');
  }

  const story = setup.story;
  const request = {
    question: setup.question.en,
    ...(story ? { story: { title: story.title, situation: story.situation, task: story.task, action: story.action, result: story.result } } : {}),
    transcript: text,
    seconds: spoken.usedSec,
    ...(setup.typed ? { typed: true } : {}),
  };
  return (
    <div className="page">
      <PageHead title={r.reviewTitle} lede={(setup.typed ? r.reviewLedeTyped : r.reviewLede)(formatDuration(spoken.usedSec))}>
        <p className="question-en" lang="en">
          {setup.question.en}
        </p>
      </PageHead>
      <div className="stack">
        {spoken.audio && (
          <Sheet title={r.recording} id="rehearse-audio">
            <div className="sheet-body">
              <BlobAudio blob={spoken.audio} />
            </div>
          </Sheet>
        )}

        <Sheet
          title={setup.typed ? r.typedReviewTitle : t.mock.transcriptTitle}
          id="rehearse-transcript"
          info={setup.typed ? undefined : t.mock.transcriptReviewNote}
        >
          <div className="sheet-body stack" style={{ gap: 12 }}>
            <label className="visually-hidden" htmlFor="rehearse-transcript-input">
              {setup.typed ? r.typedLabel : t.mock.transcriptLabel}
            </label>
            <textarea
              id="rehearse-transcript-input"
              className="textarea"
              rows={6}
              lang="en"
              value={transcript}
              placeholder={t.mock.transcriptNone}
              onChange={(e) => setTranscript(e.target.value)}
            />
            {text && (
              <ul className="bullets">
                <li>
                  {t.mock.transcriptStats(stats.words, stats.wpm)}
                  {stats.wpm !== null && ` ${t.mock.pace(stats.wpm)}`}
                </li>
                {/* 打字的不會有 um、uh：不算口頭禪 */}
                {!setup.typed && (
                  <li>
                    {stats.fillers.length > 0 ? t.mock.fillers(stats.fillers.map((f) => t.mock.fillerItem(f.word, f.count)).join(', ')) : t.mock.noFillers}
                  </li>
                )}
                <li data-warn={pronouns.we > pronouns.i || undefined}>
                  {r.pronouns(pronouns.i, pronouns.we)}
                  {pronouns.we > pronouns.i && ` ${r.tooMuchWe}`}
                </li>
              </ul>
            )}
            <BehavioralFeedbackPanel request={request} feedback={feedback} onFeedback={setFeedback} />
            <ChatPromptPanel
              disabled={!text}
              reply={chatReply}
              onReply={setChatReply}
              typed={setup.typed}
              prompts={[{ key: 'behavioral', label: t.chatPrompt.feedbackPrompt, build: () => behavioralChatPrompt({ ...request, language: locale }) }]}
            />
          </div>
        </Sheet>

        <Sheet title={r.checkTitle} id="rehearse-check" info={r.checkNote}>
          <div className="sheet-body stack" style={{ gap: 10 }}>
            {BEHAVIORAL_POINTS.map((point) => (
              <label key={point} className="check">
                <input type="checkbox" checked={covered.includes(point)} onChange={() => toggle(point)} />
                {r.checks[point]}
              </label>
            ))}
            <div className="field">
              <span className="field-label">{r.clarityLabel}</span>
              <div className="pill-group">
                {([1, 2, 3] as const).map((c) => (
                  <button key={c} type="button" aria-pressed={clarity === c} onClick={() => setClarity(c)}>
                    {r.clarity[c]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Sheet>

        {story && <StoryNotes story={story} open />}

        <div className="btn-row">
          <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
            {r.save}
          </button>
          <button type="button" className="btn btn-quiet" onClick={onAgain}>
            {r.discard}
          </button>
        </div>
      </div>
    </div>
  );
}
