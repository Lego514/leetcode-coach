import { useMemo } from 'react';
import { Link } from 'react-router';
import { getPattern } from '../data/patterns';
import type { Problem } from '../data/problems';
import { useI18n } from '../i18n';
import { rich } from '../i18n/rich';
import type { ListFilter } from '../lib/catalog';
import type { Day } from '../lib/dates';
import { patternLevels } from '../lib/motivation';
import { summarizePatterns } from '../lib/stats';
import { fadeOf } from '../lib/tree';
import type { ProgressRecord } from '../store/db';
import { ArtIcon, LEVEL_ART } from './TreeArt';
import { MasteryCell, MasteryLegend, Sheet, stageLabel } from './ui';

interface PatternSheetProps {
  problems: readonly Problem[];
  progress: ReadonlyMap<number, ProgressRecord>;
  today: Day;
  /** 進度頁選的清單：「很久沒碰」的連結照這個清單篩 */
  list: ListFilter;
}

/** 至少做過幾題才算得出「最弱」的題型（只做過一題的題型不準） */
const WEAKEST_MIN_STARTED = 2;

/** 講解最弱題型裡最不熟的一題：模擬面試的設定讀 source 和 pattern */
export const weakestExplainLink = (pattern: string) => `/mock?kind=explain&source=weak&pattern=${pattern}`;

/**
 * 進度頁的「題型」：一個題型一列，左邊是等級（樹上的小圖、上手／開花、會了幾題），右邊是每一題的熟練度方格。
 * 以前題型地圖和各題型熟練度是兩張卡，同一份題型列了兩次；下面的建議直接是按鈕
 */
export function PatternSheet({ problems, progress, today, list }: PatternSheetProps) {
  const { t, locale } = useI18n();
  const m = t.motivation;
  const p = t.progress;
  const levels = useMemo(() => patternLevels(problems, progress, today), [problems, progress, today]);
  const weakest = useMemo(
    () =>
      summarizePatterns([...problems], progress)
        .filter((s) => s.started >= WEAKEST_MIN_STARTED)
        .sort((a, b) => a.startedMastery - b.startedMastery)[0],
    [problems, progress],
  );
  const fading = problems.filter((problem) => fadeOf(progress.get(problem.id), today) > 0).length;

  if (levels.length === 0) {
    return (
      <Sheet title={p.patternsTitle} id="pattern-map">
        <p className="sheet-body sheet-note">{p.emptyList}</p>
      </Sheet>
    );
  }

  const weakestName = weakest ? getPattern(weakest.pattern, locale).name : '';
  return (
    <Sheet title={p.patternsTitle} id="pattern-map" info={p.patternsInfo}>
      <div className="sheet-body">
        <ul className="mastery-rows">
          {levels.map((level) => {
            const name = getPattern(level.pattern, locale).name;
            return (
              <li key={level.pattern} className="mastery-row">
                <Link
                  className="mastery-name"
                  data-level={level.level}
                  to={`/patterns/${level.pattern}`}
                  aria-label={m.mapTile(name, m.levels[level.level], level.ready, level.total)}
                >
                  <ArtIcon art={LEVEL_ART[level.level]} className="mastery-art" />
                  <span className="mastery-name-text">{name}</span>
                  <span className="mastery-level">
                    {m.levels[level.level]} · {m.mapCount(level.ready, level.total)}
                  </span>
                </Link>
                <div className="mastery-cells">
                  {problems
                    .filter((problem) => problem.pattern === level.pattern)
                    .map((problem) => {
                      const state = progress.get(problem.id);
                      const label = p.cellLabel(problem.title, stageLabel(t, state, today));
                      return (
                        <Link key={problem.id} to={`/problems/${problem.id}`} aria-label={label} title={label}>
                          <MasteryCell progress={state} today={today} />
                        </Link>
                      );
                    })}
                </div>
              </li>
            );
          })}
        </ul>
        <div style={{ marginTop: 14 }}>
          <MasteryLegend after={t.legend.hint} />
        </div>
        {(fading > 0 || weakest) && (
          <div className="pattern-actions">
            {weakest && (
              <p className="pattern-action">
                <span className="sheet-note">
                  {rich(p.weakest(weakestName), {
                    link: (text) => <Link to={`/patterns/${weakest.pattern}`}>{text}</Link>,
                  })}
                </span>
                <Link className="btn btn-small" to={weakestExplainLink(weakest.pattern)}>
                  {p.weakestExplain(weakestName)}
                </Link>
              </p>
            )}
            {fading > 0 && (
              <p className="pattern-action">
                <span className="sheet-note">{p.fadingCount(fading)}</span>
                <Link className="btn btn-small" to={`/problems?list=${list}&status=fading`}>
                  {p.fadingLink}
                </Link>
              </p>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}
