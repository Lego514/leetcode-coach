import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { getPattern } from '../data/patterns';
import type { Problem } from '../data/problems';
import { useI18n } from '../i18n';
import { diffDays, type Day } from '../lib/dates';
import { recallOn } from '../lib/srs';
import { dueState, needsRewrite } from '../lib/stats';
import { fadeOf, recallPercent } from '../lib/tree';
import type { ProgressRecord } from '../store/db';
import { AgainIcon, CheckIcon, DifficultyTag, lastResultLabel, LeetCodeLink, MasteryCell, PlayPauseIcon, stageLabel } from './ui';

interface ProblemRowProps {
  problem: Problem;
  progress: ProgressRecord | undefined;
  today: Day;
  /** 用螢光筆標出今天要做的題目 */
  marked?: boolean;
  showPattern?: boolean;
  companies?: string[];
  /** 這題為什麼出現，例如穿插或鞏固 */
  note?: string;
  /** 放在「該複習的題目」裡：到期是理所當然，今天到期的不再寫「該複習了」 */
  dueList?: boolean;
  /** 放在最左邊、取代方格（批次標記時的勾選框） */
  lead?: ReactNode;
  actions?: ReactNode;
}

/**
 * 一列題目。字盡量少：到期只寫逾期幾天、記得幾 % 只在快忘了才出現；
 * 上次的結果寫在方格和「重寫」的說明裡（方格的紅框是上次沒解出來，「重寫」是上次靠提示或解答）。
 * 還沒做的題不畫方格、只留空位：列表裡的虛線方格看起來像可以勾的框，新手會去點它
 */
export function ProblemRow({ problem, progress, today, marked, showPattern, companies, note, dueList, lead, actions }: ProblemRowProps) {
  const { t, fmt, locale } = useI18n();
  // 寫得不順被提早拉回來確認的題寫「該確認了」，不用紅字：照記憶曲線還記得很多
  const due = progress && dueState(progress, today);
  // 到期而且上次靠提示或解答的題目，標成「重寫」
  const rewrite = progress && progress.due <= today && needsRewrite(progress);
  // 今天還記得的機率（FSRS）；舊版沒有穩定度的紀錄算不出來就不顯示
  const recall = recallOn(progress, today);
  const recallPct = recall === undefined ? undefined : recallPercent(recall);
  const fade = fadeOf(progress, today);
  const lastResult = progress && t.common.lastResult(lastResultLabel(t, progress));
  const stage = stageLabel(t, progress, today);

  return (
    <div className="problem-row">
      {lead ??
        (progress ? (
          <MasteryCell progress={progress} label={lastResult ? t.row.cellLabel(stage, lastResult) : stage} today={today} />
        ) : (
          <span className="row-slot" aria-hidden="true" />
        ))}
      <div className="problem-main">
        <div className="problem-title">
          <span className="problem-num">{problem.id}</span>
          <Link to={`/problems/${problem.id}`} className={marked ? 'marked' : undefined}>
            {problem.title}
          </Link>
        </div>
        <div className="problem-meta">
          <DifficultyTag difficulty={problem.difficulty} />
          {showPattern && <span>{getPattern(problem.pattern, locale).name}</span>}
          {progress && !(dueList && due === 'due') ? (
            <span className={due === 'overdue' ? 'overdue' : undefined} title={due === 'confirm' ? t.row.dueConfirmWhy : undefined}>
              {due === 'later'
                ? t.row.nextReview(fmt.day(progress.due, false))
                : due === 'confirm'
                  ? t.row.dueConfirm
                  : due === 'overdue'
                    ? t.row.dueOverdue(diffDays(progress.due, today))
                    : t.row.dueNow}
            </span>
          ) : null}
          {recallPct !== undefined && fade > 0 && (
            <span className="chip chip-recall" data-fade={fade} title={t.common.recallChance(recallPct)}>
              {t.row.recallTag(recallPct)}
            </span>
          )}
          {rewrite && (
            <span className="chip chip-rewrite" title={lastResult}>
              {t.common.rewriteTag}
            </span>
          )}
          {note && <span className="problem-note">{note}</span>}
          {problem.premium && <span>{t.common.premium}</span>}
          {problem.custom && <span>{t.common.customTag}</span>}
          {companies?.map((c) => (
            <span key={c} className="chip">
              {c}
            </span>
          ))}
        </div>
      </div>
      <div className="problem-actions">
        <LeetCodeLink slug={problem.slug} />
        {actions}
      </div>
    </div>
  );
}

interface RowActionsProps {
  problem: Problem;
  /** 到期的題目：主要按鈕是「複習」，打開複習頁先做這題（要重寫、計時寫一次都在複習頁裡） */
  review?: boolean;
  /** 題庫一整頁都是題目，主要按鈕不用強調色 */
  plain?: boolean;
  onLog: () => void;
}

/** 題目列的兩個按鈕：計時做（到期的題是複習），和已經在 LeetCode 寫完、直接記下來 */
export function RowActions({ problem, review, plain, onLog }: RowActionsProps) {
  const { t } = useI18n();
  return (
    <>
      <Link
        className={plain ? 'btn btn-small' : 'btn btn-small btn-primary'}
        to={review ? `/review?problem=${problem.id}` : `/practice/${problem.id}`}
      >
        {review ? <AgainIcon /> : <PlayPauseIcon running={false} />}
        {review ? t.common.reviewIt : t.common.startTimed}
      </Link>
      <button type="button" className="btn btn-small btn-quiet" onClick={onLog}>
        <CheckIcon />
        {t.common.logIt}
      </button>
    </>
  );
}
