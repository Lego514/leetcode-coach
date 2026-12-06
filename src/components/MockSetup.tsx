import { useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { EXPLAIN_SECONDS, MOCK_MINUTES, TYPED_EXPLAIN_SECONDS } from '../data/interview';
import { getPattern, getPatterns, type PatternId } from '../data/patterns';
import type { Difficulty, Problem } from '../data/problems';
import { useI18n } from '../i18n';
import { problemsInList, skipPremium } from '../lib/catalog';
import { speechSupported } from '../lib/speech';
import { strengthNow } from '../lib/srs';
import { lastMockKind, lastTranscriptChoice, rememberMockKind, rememberTranscriptChoice } from '../store/mockPrefs';
import type { MockKind } from '../store/db';
import { useCatalog, useProgressMap, useSettings, useToday } from '../store/queries';
import { MicIcon, PlayPauseIcon, Sheet } from './ui';

/** 按下開始時決定好的這一次練習 */
export interface Session {
  problem: Problem;
  kind: MockKind;
  limitSec: number;
  withAudio: boolean;
  withTranscript: boolean;
  /** 講解練習用打字代替講出來（不方便出聲的時候） */
  typed: boolean;
  startedAt: string;
}

type Source = 'unseen' | 'seen' | 'weak' | 'any';

const SOURCES: Source[] = ['unseen', 'seen', 'weak', 'any'];

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/* 摘要裡每一項前面的小圖示：時間、打字、錄音、逐字稿（用說的是麥克風） */
function ClockIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.75V8l2.25 1.5" />
    </svg>
  );
}

function KeyboardIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <rect x="1.75" y="4" width="12.5" height="8" rx="1.5" />
      <path d="M4.5 6.75h.01M7 6.75h.01M9.5 6.75h.01M12 6.75h.01M5 9.5h6" />
    </svg>
  );
}

function RecordIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="8" cy="8" r="3" fill="currentColor" />
    </svg>
  );
}

function TranscriptIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <path d="M3 4h10M3 7h10M3 10h6M11 12.5l1.5-1.5L10 8.5" />
    </svg>
  );
}

function ChevronDownIcon() {
  return (
    <svg className="chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
}

/**
 * 開始一次練習：上面一行摘要（哪一題、幾分鐘、怎麼講、錄不錄音、要不要逐字稿），按「開始計時」就開始；
 * 要改才打開「調整」。連結指定了題目（題目頁、複習頁、紀錄的「再講一次」）通常一鍵就能開始
 */
export function MockSetup({ onStart }: { onStart: (session: Session) => void }) {
  const { t, locale } = useI18n();
  const settings = useSettings();
  const catalog = useCatalog();
  const { progress } = useProgressMap();
  const day = useToday();
  const [params] = useSearchParams();
  const presetId = params.get('problem') ?? '';
  // 連結指定了就照連結（題目頁的「模擬面試這題」沒寫 kind，是完整模擬）；直接打開時用上次選的
  const presetKind: MockKind =
    params.get('kind') === 'explain' ? 'explain' : params.get('kind') === 'full' || presetId ? 'full' : (lastMockKind() ?? 'full');

  const [kind, setKind] = useState<MockKind>(presetKind);
  const [adjusting, setAdjusting] = useState(false);
  const [pick, setPick] = useState<'random' | 'specific'>(presetId ? 'specific' : 'random');
  const [specific, setSpecific] = useState(presetId);
  const [source, setSource] = useState<Source>(presetKind === 'explain' ? 'seen' : 'unseen');
  const [difficulty, setDifficulty] = useState<'any' | Difficulty>('any');
  const [patternId, setPatternId] = useState<'any' | PatternId>('any');
  const [minutes, setMinutes] = useState('');
  const [withAudio, setWithAudio] = useState(true);
  const [canTranscribe] = useState(speechSupported);
  // AI 回饋和追問要有逐字稿；預設不勾（聲音會送到語音辨識服務），勾過就記住
  const [withTranscript, setWithTranscript] = useState(lastTranscriptChoice);
  // 講解練習：用說的，或在不方便出聲的地方用打字
  const [how, setHow] = useState<'speak' | 'type'>('speak');
  const typed = kind === 'explain' && how === 'type';
  const [error, setError] = useState<'notFound' | 'noMatch' | null>(null);

  const listProblems = useMemo(
    () => skipPremium(problemsInList(catalog, settings.activeList), settings.skipPremium, (id) => progress.has(id)),
    [catalog, settings.activeList, settings.skipPremium, progress],
  );

  const pool = useMemo(() => {
    let result = listProblems.filter(
      (p) => (difficulty === 'any' || p.difficulty === difficulty) && (patternId === 'any' || p.pattern === patternId),
    );
    if (source === 'unseen') result = result.filter((p) => !progress.has(p.id));
    if (source === 'seen' || source === 'weak') result = result.filter((p) => progress.has(p.id));
    if (source === 'weak') {
      result = result
        .slice()
        .sort((a, b) => strengthNow(progress.get(a.id), day) - strengthNow(progress.get(b.id), day))
        .slice(0, 10);
    }
    return result;
  }, [listProblems, difficulty, patternId, source, progress, day]);

  const specificProblem = catalog.byId.get(Number.parseInt(specific, 10));
  const explainSeconds = typed ? TYPED_EXPLAIN_SECONDS : EXPLAIN_SECONDS;
  const transcriptOn = canTranscribe && withTranscript;

  function chooseKind(next: MockKind) {
    setKind(next);
    rememberMockKind(next);
    setSource(next === 'explain' ? 'seen' : 'unseen');
  }

  // 找不到題目或沒有符合的題：打開「調整」，才看得到要改哪裡
  function fail(reason: 'notFound' | 'noMatch') {
    setError(reason);
    setAdjusting(true);
  }

  function start(e: FormEvent) {
    e.preventDefault();
    setError(null);
    let problem: Problem | undefined;
    if (pick === 'specific') {
      problem = specificProblem;
      if (!problem) return fail('notFound');
    } else {
      if (pool.length === 0) return fail('noMatch');
      problem = pickRandom(pool);
    }
    const auto = kind === 'explain' ? explainSeconds : MOCK_MINUTES[problem.difficulty] * 60;
    const custom = Number(minutes);
    onStart({
      problem,
      kind,
      limitSec: custom > 0 ? Math.round(custom * 60) : auto,
      withAudio: !typed && withAudio,
      withTranscript: !typed && transcriptOn,
      typed,
      startedAt: new Date().toISOString(),
    });
  }

  const s = t.mock.summary;
  const custom = Number(minutes);
  const timeText = custom > 0 ? s.minutes(custom) : kind === 'explain' ? s.minutes(explainSeconds / 60) : s.autoTime;
  const problemText =
    pick === 'specific' ? (specificProblem ? `${specificProblem.id}. ${specificProblem.title}` : s.noProblem) : s.sources[source];

  return (
    <Sheet title={t.mock.setupTitle} id="mock-setup">
      <form className="sheet-body stack" style={{ gap: 20 }} onSubmit={start}>
        {error && (
          <p className="form-error" role="alert">
            {t.mock[error]}
          </p>
        )}

        <div className="field">
          <span className="field-label" id="kind-label">
            {t.mock.kind}
          </span>
          <div className="segmented" role="group" aria-labelledby="kind-label">
            {/* 講解練習放前面：兩分鐘就能練，是最常用的 */}
            {(['explain', 'full'] as const).map((k) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => chooseKind(k)}>
                {t.mock.kinds[k]}
              </button>
            ))}
          </div>
          <span className="field-hint">
            {kind === 'full' ? t.mock.fullHint(MOCK_MINUTES.Easy, MOCK_MINUTES.Medium, MOCK_MINUTES.Hard) : t.mock.explainHint}
          </span>
        </div>

        <div className="mock-summary">
          <div className="mock-summary-text">
            <p className="mock-summary-problem">{problemText}</p>
            <ul className="mock-summary-facts" aria-label={s.label}>
              {pick === 'random' && difficulty !== 'any' && <li>{difficulty}</li>}
              {pick === 'random' && patternId !== 'any' && <li>{getPattern(patternId, locale).name}</li>}
              <li>
                <ClockIcon />
                {timeText}
              </li>
              {kind === 'explain' && (
                <li>
                  {typed ? <KeyboardIcon /> : <MicIcon />}
                  {t.mock.hows[how]}
                </li>
              )}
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
                </li>
              )}
            </ul>
          </div>
          <button
            type="button"
            className="btn btn-small btn-quiet mock-adjust-toggle"
            aria-expanded={adjusting}
            aria-controls="mock-adjust"
            onClick={() => setAdjusting((open) => !open)}
          >
            {t.mock.adjust}
            <ChevronDownIcon />
          </button>
        </div>

        <div id="mock-adjust" className="stack mock-adjust" style={{ gap: 20 }} hidden={!adjusting}>
          {kind === 'explain' && (
            <div className="field">
              <span className="field-label" id="how-label">
                {t.mock.how}
              </span>
              <div className="segmented" role="group" aria-labelledby="how-label">
                {(['speak', 'type'] as const).map((h) => (
                  <button key={h} type="button" aria-pressed={how === h} onClick={() => setHow(h)}>
                    {t.mock.hows[h]}
                  </button>
                ))}
              </div>
              {typed && <span className="field-hint">{t.mock.typedHint(TYPED_EXPLAIN_SECONDS / 60)}</span>}
            </div>
          )}

          <div className="field">
            <span className="field-label" id="pick-label">
              {t.mock.pick}
            </span>
            <div className="segmented" role="group" aria-labelledby="pick-label">
              <button type="button" aria-pressed={pick === 'random'} onClick={() => setPick('random')}>
                {t.mock.random}
              </button>
              <button type="button" aria-pressed={pick === 'specific'} onClick={() => setPick('specific')}>
                {t.mock.specific}
              </button>
            </div>
          </div>

          {pick === 'random' ? (
            <div className="form-grid">
              <label className="field span-2">
                <span className="field-label">{t.mock.source}</span>
                <select className="select" value={source} onChange={(e) => setSource(e.target.value as Source)}>
                  {SOURCES.map((src) => (
                    <option key={src} value={src}>
                      {t.mock.sources[src]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">{t.problems.difficulty}</span>
                <select className="select" value={difficulty} onChange={(e) => setDifficulty(e.target.value as 'any' | Difficulty)}>
                  <option value="any">{t.common.anyOption}</option>
                  <option>Easy</option>
                  <option>Medium</option>
                  <option>Hard</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">{t.problems.pattern}</span>
                <select className="select" value={patternId} onChange={(e) => setPatternId(e.target.value as 'any' | PatternId)}>
                  <option value="any">{t.common.anyOption}</option>
                  {getPatterns(locale).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="field-hint span-2">{t.mock.poolInfo(t.lists.labels[settings.activeList], pool.length)}</p>
            </div>
          ) : (
            <label className="field">
              <span className="field-label">{t.mock.number}</span>
              <input
                className="input"
                list="mock-problem-options"
                inputMode="numeric"
                placeholder={t.mock.numberPlaceholder}
                value={specific}
                onChange={(e) => setSpecific(e.target.value)}
              />
              <datalist id="mock-problem-options">
                {catalog.problems.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.title}
                  </option>
                ))}
              </datalist>
              <span className="field-hint">
                {specificProblem ? t.mock.selected(specificProblem.title, specificProblem.difficulty) : t.mock.numberHint}
              </span>
            </label>
          )}

          <div className="form-grid">
            <label className="field">
              <span className="field-label">{t.mock.minutes}</span>
              <input
                className="input"
                type="number"
                inputMode="decimal"
                min={1}
                max={120}
                step="any"
                placeholder={kind === 'explain' ? String(explainSeconds / 60) : t.mock.autoMinutes}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </label>
            {/* 用打字的講解不錄音、不開語音辨識 */}
            {!typed && (
              <>
                <label className="field" style={{ justifyContent: 'flex-end' }}>
                  <span style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 38 }}>
                    <input type="checkbox" checked={withAudio} onChange={(e) => setWithAudio(e.target.checked)} />
                    {t.mock.recordAudio}
                  </span>
                </label>
                <p className="field-hint span-2">{t.mock.audioPrivacy}</p>
                <div className="field span-2">
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input
                      type="checkbox"
                      checked={transcriptOn}
                      disabled={!canTranscribe}
                      aria-describedby="transcript-hint"
                      onChange={(e) => {
                        setWithTranscript(e.target.checked);
                        rememberTranscriptChoice(e.target.checked);
                      }}
                    />
                    {t.mock.transcriptOption}
                    {canTranscribe && <span className="chip chip-ai">{t.mock.transcriptForAi}</span>}
                  </label>
                  <span className="field-hint" id="transcript-hint">
                    {canTranscribe ? t.mock.transcriptHint : t.mock.transcriptUnsupported}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="btn-row">
          <button type="submit" className="btn btn-primary">
            <PlayPauseIcon running={false} />
            {t.mock.startTimer}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
