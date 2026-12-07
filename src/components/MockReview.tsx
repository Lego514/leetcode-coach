import { lazy, Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import type { StoredStuckReason } from '../../shared/constants';
import type { ExplanationFeedback, FollowUpRecord } from '../../shared/protocol';
import { CLARITY_OPTIONS, EXPLAIN_CHECKS, INTERVIEW_STEPS } from '../data/interview';
import type { Problem } from '../data/problems';
import { useI18n } from '../i18n';
import { formatDuration, today } from '../lib/dates';
import { suggestRating } from '../lib/practice';
import { speechSupported } from '../lib/speech';
import { RATINGS, type Rating } from '../lib/srs';
import { recordAttempt, saveMock } from '../store/actions';
import type { Clarity, MockRecord } from '../store/db';
import { useNote } from '../store/queries';
import { BlobAudio } from './BlobAudio';
import type { Session } from './MockSetup';
import { ReferenceExplanation, useHasExplanation } from './ReferenceExplanation';
import { StuckPicker } from './StuckPicker';
import { useToast } from './toast';
import { TranscriptReview } from './TranscriptReview';
import { Dialog, PageHead, Sheet } from './ui';

export interface SessionResult {
  usedSec: number;
  /** 計時時勾的重點（講解練習）或做完的步驟（完整模擬） */
  steps: string[];
  audio: Blob | null;
  /** 沒有開啟逐字稿時為 null */
  transcript: string | null;
  hints: number;
  sawSolution: boolean;
}

/**
 * 講完（或做完）之後的檢討：
 * 右邊是講到的重點（計時時勾的先勾好，這裡還能改）、評分和儲存，往下看逐字稿、參考講法時一直在旁邊；手機上放最前面。
 * 左邊是錄音、逐字稿和 AI、自己的講解稿、參考講法
 */
export function MockReview({ session, result, onDone }: { session: Session; result: SessionResult; onDone: () => void }) {
  const { t } = useI18n();
  const { problem } = session;
  const note = useNote(problem.id);
  const toast = useToast();
  const isFull = session.kind === 'full';
  const [rating, setRating] = useState<Rating | null>(isFull ? suggestRating(result.hints, result.sawSolution) : null);
  const [stuck, setStuck] = useState<StoredStuckReason[]>([]);
  const [clarity, setClarity] = useState<Clarity | null>(null);
  const [reflection, setReflection] = useState('');
  const [transcript, setTranscript] = useState(result.transcript ?? '');
  const [feedback, setFeedback] = useState<ExplanationFeedback | null>(null);
  const [followUp, setFollowUp] = useState<FollowUpRecord | null>(null);
  const [chatReply, setChatReply] = useState('');
  const [steps, setSteps] = useState<string[]>(result.steps);
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const canSave = isFull ? rating !== null : clarity !== null;

  const items = isFull
    ? INTERVIEW_STEPS.map((s) => ({ id: s.id as string, label: t.interview.steps[s.id].name }))
    : EXPLAIN_CHECKS.map((c) => ({ id: c as string, label: t.interview.explainChecks[c] }));
  // 存的順序跟清單一樣，不管先勾哪一個
  const covered = items.map((i) => i.id).filter((id) => steps.includes(id));
  const toggleStep = (id: string) => setSteps((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  async function save() {
    if (!canSave || saving) return;
    setSaving(true);
    const record: Omit<MockRecord, 'id' | 'uid'> = {
      problemId: problem.id,
      kind: session.kind,
      day: today(),
      startedAt: session.startedAt,
      limitSec: session.limitSec,
      usedSec: result.usedSec,
      steps: covered,
      reflection: reflection.trim(),
    };
    if (rating) record.rating = rating;
    if (clarity) record.clarity = clarity;
    if (session.typed) record.typed = true;
    if (result.hints > 0) record.hints = result.hints;
    if (result.sawSolution) record.sawSolution = true;
    if (result.audio) record.audio = result.audio;
    if (transcript.trim()) record.transcript = transcript.trim();
    if (feedback) record.feedback = feedback;
    if (followUp?.items.length) record.followUp = followUp;
    if (chatReply.trim()) record.chatReply = chatReply.trim();
    await saveMock(record);
    if (isFull && rating) {
      await recordAttempt(problem.id, rating, {
        mode: 'mock',
        minutes: Math.max(1, Math.round(result.usedSec / 60)),
        hints: result.hints,
        sawSolution: result.sawSolution,
        stuck,
      });
    }
    toast(t.mock.savedToast);
    onDone();
  }

  const overBy = result.usedSec - session.limitSec;

  return (
    <>
      <PageHead
        title={t.mock.reviewTitle(problem.title)}
        lede={t.mock.reviewLede(
          t.mock.kinds[session.kind],
          formatDuration(result.usedSec),
          overBy > 0 ? formatDuration(overBy) : null,
          formatDuration(session.limitSec),
          isFull
            ? t.mock.coverageFull(covered.length, INTERVIEW_STEPS.length, result.hints, result.sawSolution)
            : t.mock.coverageExplain(covered.length, EXPLAIN_CHECKS.length),
        )}
      />

      <div className="split mock-review">
        <div className="stack mock-review-main">
          {result.audio && (
            <Sheet title={t.mock.playbackTitle} id="playback">
              <div className="sheet-body stack" style={{ gap: 10 }}>
                <BlobAudio blob={result.audio} />
                <p className="sheet-note">{t.mock.playbackHint}</p>
              </div>
            </Sheet>
          )}

          {/* 沒有逐字稿就沒有 AI 回饋：講完才發現的話，至少說清楚為什麼、下次怎麼做 */}
          {result.transcript === null && (
            <p className="notice" role="note">
              {(speechSupported() ? t.mock.noTranscriptNote : t.mock.noTranscriptUnsupported)(session.kind === 'explain')}
            </p>
          )}
          {result.transcript !== null && (
            <TranscriptReview
              problem={problem}
              feedback={feedback}
              onFeedback={setFeedback}
              value={transcript}
              onChange={setTranscript}
              usedSec={result.usedSec}
              currentScript={note?.explanation ?? ''}
              followUp={followUp}
              onFollowUp={setFollowUp}
              chatReply={chatReply}
              onChatReply={setChatReply}
              typed={session.typed}
            />
          )}

          {/* 還沒有講解稿就不放這張：逐字稿那裡有「存成這題的講解稿」 */}
          {!isFull && note?.explanation && (
            <Sheet title={t.mock.compareTitle} id="compare">
              <div className="sheet-body">
                <p className="prose-block" lang="en">
                  {note.explanation}
                </p>
              </div>
            </Sheet>
          )}

          <ReviewReference problem={problem} />
        </div>

        <div className="stack mock-review-side">
          <Sheet
            title={isFull ? t.mock.coverageFullTitle : t.mock.coverageExplainTitle}
            id="coverage"
            note={t.mock.coverageCount(covered.length, items.length)}
          >
            <ul className="sheet-body checklist stack" style={{ gap: 8 }}>
              {items.map((item) => {
                const key = `covered-${item.id}`;
                return (
                  <li key={item.id}>
                    <input id={key} type="checkbox" checked={steps.includes(item.id)} onChange={() => toggleStep(item.id)} />
                    <label htmlFor={key}>{item.label}</label>
                  </li>
                );
              })}
            </ul>
          </Sheet>

          <Sheet title={isFull ? t.mock.rateFull : session.typed ? t.mock.rateTyped : t.mock.rateExplain} id="self-rating">
            <div className="sheet-body stack" style={{ gap: 16 }}>
              <div className="rating-grid">
                {isFull
                  ? RATINGS.map((r) => (
                      <button key={r} type="button" className="rating-option" aria-pressed={rating === r} onClick={() => setRating(r)}>
                        <span className="rating-label">{t.ratings[r].label}</span>
                        <span className="rating-detail">{t.ratings[r].detail}</span>
                      </button>
                    ))
                  : CLARITY_OPTIONS.map((c) => {
                      // 用打字的問寫得順不順
                      const option = session.typed ? t.interview.clarityTyped[c] : t.interview.clarity[c];
                      return (
                        <button key={c} type="button" className="rating-option" aria-pressed={clarity === c} onClick={() => setClarity(c)}>
                          <span className="rating-label">{option.label}</span>
                          <span className="rating-detail">{option.detail}</span>
                        </button>
                      );
                    })}
              </div>
              {isFull && <p className="field-hint">{t.mock.suggestedHint}</p>}
              {isFull && <StuckPicker value={stuck} onChange={setStuck} />}
              <label className="field">
                <span className="field-label">{t.mock.reflection}</span>
                <textarea
                  className="textarea"
                  rows={3}
                  value={reflection}
                  onChange={(e) => setReflection(e.target.value)}
                  placeholder={t.mock.reflectionPlaceholder}
                />
              </label>
              <div className="btn-row">
                <button className="btn btn-primary" disabled={!canSave || saving} onClick={() => void save()}>
                  {t.common.saveRecord}
                </button>
                <button className="btn btn-quiet" onClick={() => setConfirmDiscard(true)}>
                  {t.mock.discard}
                </button>
                {!canSave && <span className="sheet-note">{t.mock.pickRating}</span>}
              </div>
            </div>
          </Sheet>
        </div>
      </div>

      <Dialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        title={t.mock.discardTitle}
        footer={
          <>
            <button className="btn btn-quiet" onClick={() => setConfirmDiscard(false)}>
              {t.common.back}
            </button>
            <button className="btn btn-danger" onClick={onDone}>
              {t.mock.discard}
            </button>
          </>
        }
      >
        <p>{t.mock.discardBody}</p>
      </Dialog>
    </>
  );
}

const ReferenceBoardView = lazy(async () => ({ default: (await import('./board/ReferenceBoardView')).ReferenceBoardView }));

/** 講完之後對照參考講法；參考板書蓋在這一頁上打開，換頁會丟掉還沒存的這次講解 */
function ReviewReference({ problem }: { problem: Problem }) {
  const { t } = useI18n();
  const hasExplanation = useHasExplanation(problem.id);
  const [boardOpen, setBoardOpen] = useState(false);
  if (!hasExplanation) return null;
  return (
    <Sheet title={t.reference.title} id="reference" info={t.reference.compareNote}>
      <div className="sheet-body">
        <ReferenceExplanation problemId={problem.id} open onOpenBoard={() => setBoardOpen(true)} />
      </div>
      {/* 放在 body 下面：卡片裡的樣式會讓全螢幕的白板跟著卡片走，手機上跑到畫面外。複製到自己的白板後留在這一頁 */}
      {boardOpen &&
        createPortal(
          <Suspense fallback={null}>
            <ReferenceBoardView problem={problem} onClose={() => setBoardOpen(false)} onCopied={() => setBoardOpen(false)} />
          </Suspense>,
          document.body,
        )}
    </Sheet>
  );
}
