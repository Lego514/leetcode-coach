import { useMemo, useState } from 'react';
import type { ExplanationFeedback, FollowUpRecord } from '../../shared/protocol';
import type { Problem } from '../data/problems';
import { useI18n } from '../i18n';
import { transcriptStats } from '../lib/transcript';
import { saveNote } from '../store/actions';
import { getPattern } from '../data/patterns';
import { explanationChatPrompt, followUpChatPrompt } from '../lib/chatPrompts';
import { AiFeedbackPanel } from './AiFeedbackPanel';
import { ChatPromptPanel } from './ChatPromptPanel';
import { FollowUpPanel } from './FollowUpPanel';
import { useToast } from './toast';
import { useAiGate } from './useAiGate';
import { Dialog, Sheet } from './ui';

// 講完之後看逐字稿：可以修改、看字數和語速、存成講解稿、請 Claude 給回饋。
// 模擬面試的講解練習和白板的講解模式都用這個。

interface TranscriptReviewProps {
  /** 自由白板沒有題目：只看逐字稿和語速，不能存成講解稿或請 AI 回饋 */
  problem?: Problem;
  feedback: ExplanationFeedback | null;
  onFeedback: (feedback: ExplanationFeedback) => void;
  value: string;
  onChange: (value: string) => void;
  usedSec: number;
  currentScript: string;
  /** 面試官追問；有題目時才有 */
  followUp?: FollowUpRecord | null;
  onFollowUp?: (value: FollowUpRecord) => void;
  /** 貼回來的 ChatGPT 或 Claude 回覆；有題目時才有 */
  chatReply?: string;
  onChatReply?: (reply: string) => void;
  /** 用打字代替講出來：標題寫「你的講解」，只算字數（沒有語速、口頭禪），送 AI 時說明是打的 */
  typed?: boolean;
}

export function TranscriptReview({
  problem,
  feedback,
  onFeedback,
  value,
  onChange,
  usedSec,
  currentScript,
  followUp,
  onFollowUp,
  chatReply,
  onChatReply,
  typed,
}: TranscriptReviewProps) {
  const { t, locale } = useI18n();
  const toast = useToast();
  // AI 不能用時（沒登入、帳號不在名單…），回饋和追問合成一行說明，不各寫一次
  const { gate } = useAiGate();
  // 等待確認要存成講解稿的文字：逐字稿本身或 AI 的參考講法
  const [pendingScript, setPendingScript] = useState<string | null>(null);
  const text = value.trim();
  const stats = useMemo(() => transcriptStats(text, usedSec), [text, usedSec]);

  // 貼到 ChatGPT 或 Claude 的提示詞：按下複製時才組，用的是當下修正過的逐字稿
  const chatRequest = (p: Problem) => ({
    problem: { id: p.id, title: p.title, difficulty: p.difficulty, pattern: getPattern(p.pattern, 'en').name },
    transcript: text,
    seconds: usedSec,
    language: locale,
    ...(typed ? { typed: true } : {}),
  });
  const chatPrompts = problem
    ? [
        { key: 'feedback', label: t.chatPrompt.feedbackPrompt, build: () => explanationChatPrompt(chatRequest(problem)) },
        { key: 'follow-up', label: t.chatPrompt.followUpPrompt, build: () => followUpChatPrompt(chatRequest(problem)) },
      ]
    : [];

  async function saveScript(script: string) {
    setPendingScript(null);
    if (!problem) return;
    await saveNote(problem.id, { explanation: script });
    toast(t.mock.scriptSaved);
  }

  function requestSave(script: string) {
    if (currentScript.trim() && currentScript.trim() !== script.trim()) setPendingScript(script);
    else void saveScript(script);
  }

  return (
    <Sheet
      title={typed ? t.mock.typedReviewTitle : t.mock.transcriptTitle}
      id="transcript-review"
      info={typed ? t.mock.typedReviewNote : t.mock.transcriptReviewNote}
    >
      <div className="sheet-body stack" style={{ gap: 12 }}>
        <label className="visually-hidden" htmlFor="transcript-input">
          {typed ? t.mock.typedLabel : t.mock.transcriptLabel}
        </label>
        <textarea
          id="transcript-input"
          className="textarea"
          rows={6}
          lang="en"
          value={value}
          placeholder={t.mock.transcriptNone}
          onChange={(e) => onChange(e.target.value)}
        />
        {text && typed && <p className="sheet-note">{t.mock.typedWords(stats.words)}</p>}
        {text && !typed && (
          <ul className="bullets">
            <li>
              {t.mock.transcriptStats(stats.words, stats.wpm)}
              {stats.wpm !== null && ` ${t.mock.pace(stats.wpm)}`}
            </li>
            <li>
              {stats.fillers.length > 0
                ? t.mock.fillers(stats.fillers.map((f) => t.mock.fillerItem(f.word, f.count)).join(', '))
                : t.mock.noFillers}
            </li>
          </ul>
        )}
        {problem && (
          <>
            <div>
              <button type="button" className="btn btn-small" disabled={!text} onClick={() => requestSave(text)}>
                {t.mock.saveAsScript}
              </button>
            </div>
            {gate ? (
              <div className="ai-feedback stack" style={{ gap: 8 }}>
                <h3 className="ai-feedback-title">{onFollowUp ? t.mock.aiGateTitle : t.mock.aiTitle}</h3>
                <p className="sheet-note">{gate}</p>
              </div>
            ) : (
              <>
                <AiFeedbackPanel
                  problem={problem}
                  transcript={value}
                  usedSec={usedSec}
                  feedback={feedback}
                  onFeedback={onFeedback}
                  onUseScript={requestSave}
                  typed={typed}
                />
                {onFollowUp && (
                  <FollowUpPanel problem={problem} transcript={value} usedSec={usedSec} value={followUp ?? null} onChange={onFollowUp} typed={typed} />
                )}
              </>
            )}
            {onChatReply && (
              <ChatPromptPanel
                disabled={!text}
                reply={chatReply ?? ''}
                onReply={onChatReply}
                prompts={chatPrompts}
                typed={typed}
              />
            )}
          </>
        )}
      </div>
      <Dialog
        open={pendingScript !== null}
        onClose={() => setPendingScript(null)}
        title={t.mock.replaceScriptTitle}
        footer={
          <>
            <button className="btn btn-quiet" onClick={() => setPendingScript(null)}>
              {t.common.cancel}
            </button>
            <button className="btn btn-primary" onClick={() => pendingScript !== null && void saveScript(pendingScript)}>
              {t.mock.replaceScript}
            </button>
          </>
        }
      >
        <p>{t.mock.replaceScriptBody}</p>
      </Dialog>
    </Sheet>
  );
}
