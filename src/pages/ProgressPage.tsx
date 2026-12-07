import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { AlgorithmTree } from '../components/AlgorithmTree';
import { CompanionSheet } from '../components/Companion';
import { ExplainProgressSheet } from '../components/ExplainProgress';
import { ActivityHeatmap, WeeklyChart } from '../components/charts';
import { ReadinessSheet, useRecapNumbers, WeeklyRecap } from '../components/Motivation';
import { PatternSheet } from '../components/PatternSheet';
import { StuckSummary } from '../components/StuckSummary';
import { PageHead, Sheet, useInfoToggle, type SheetFold } from '../components/ui';
import { useI18n } from '../i18n';
import { rich } from '../i18n/rich';
import { LIST_FILTERS, problemsInList, type ListFilter } from '../lib/catalog';
import { addDays, startOfWeek } from '../lib/dates';
import { isReady } from '../lib/motivation';
import { stageOf } from '../lib/srs';
import {
  countByDay,
  longestStreak,
  practiceAttempts,
  practicePortions,
  practiceStreak,
  weeklyCounts,
} from '../lib/stats';
import { STUCK_WINDOW_DAYS, summarizeStuck } from '../lib/stuck';
import { retentionOf } from '../store/progress';
import { useAttempts, useCardReviews, useCatalog, useMetaMap, useMocks, useProgressMap, useRehearsals, useSettings, useToday } from '../store/queries';

const NO_ATTEMPTS: never[] = [];
const NO_MOCKS: never[] = [];

/** 熱度圖顯示一整年（含本週共 53 週） */
const HEATMAP_WEEKS = 53;

/** 每週回顧、每週次數、熱度圖預設收起來：最在意的指標（樹、講解、準備度）在第一、二屏 */
const FOLDED = ['weekly-recap', 'weekly', 'heatmap'] as const;
type FoldedId = (typeof FOLDED)[number];

/** 標題下的跳轉小籤：卡片的 id（Sheet 的標題）和小籤上的字 */
const JUMPS = [
  { id: 'algorithm-tree', key: 'tree' },
  { id: 'explain-progress', key: 'explain' },
  { id: 'readiness', key: 'readiness' },
  { id: 'stuck', key: 'stuck' },
  { id: 'pattern-map', key: 'patterns' },
  { id: 'weekly-recap', key: 'weekly' },
] as const;

const isFolded = (id: string): id is FoldedId => (FOLDED as readonly string[]).includes(id);

export function ProgressPage() {
  const { t } = useI18n();
  const day = useToday();
  const settings = useSettings();
  const catalog = useCatalog();
  const { progress } = useProgressMap();
  const attempts = useAttempts();
  const mocks = useMocks();
  const cardReviews = useCardReviews();
  const rehearsals = useRehearsals();
  const meta = useMetaMap();
  const [listChoice, setListChoice] = useState<ListFilter | null>(null);
  const list = listChoice ?? settings.activeList;
  // 連結直接指到收起來的卡片（#/progress#heatmap）時，一打開就展開那張
  const { hash } = useLocation();
  const [opened, setOpened] = useState<ReadonlySet<FoldedId>>(() => {
    const id = decodeURIComponent(hash.slice(1));
    return new Set(isFolded(id) ? [id] : []);
  });
  const fold = (id: FoldedId): SheetFold => ({
    open: opened.has(id),
    onToggle: () => setOpened((prev) => new Set(prev.has(id) ? [...prev].filter((x) => x !== id) : [...prev, id])),
  });
  const openFold = (id: string) => {
    if (isFolded(id)) setOpened((prev) => new Set([...prev, id]));
  };

  const problems = useMemo(() => problemsInList(catalog, list), [catalog, list]);
  // 批次標記的舊題不算練習次數
  const allAttempts = useMemo(() => practiceAttempts(attempts ?? []), [attempts]);
  const weeks = useMemo(() => weeklyCounts(allAttempts, day, 12), [allAttempts, day]);
  const byDay = useMemo(() => countByDay(allAttempts), [allAttempts]);
  const otherDays = useMemo(() => [...(cardReviews ?? []), ...(rehearsals ?? [])].map((r) => r.day), [cardReviews, rehearsals]);

  const started = problems.filter((p) => progress.has(p.id)).length;
  // 整個 App 只用三個詞：做過、會了（現在解得出來）、已熟練（階段），跟準備度、各題型、樹的數字一樣
  const ready = problems.filter((p) => isReady(progress.get(p.id), day)).length;
  const mastered = problems.filter((p) => stageOf(progress.get(p.id)) === 'mastered').length;
  // 做過微複習的日子也算連續天數
  const streak = practiceStreak(practicePortions(allAttempts, cardReviews ?? [], rehearsals ?? []), day);
  // 熱度圖的範圍：練題目或做微複習都算有練習的一天，和連續天數的算法一樣
  const yearStart = addDays(startOfWeek(day), -7 * (HEATMAP_WEEKS - 1));
  const inYear = (d: string) => d >= yearStart && d <= day;
  const cardDays = useMemo(() => new Set((cardReviews ?? []).map((r) => r.day)), [cardReviews]);
  const yearSessions = allAttempts.filter((a) => inYear(a.day)).length;
  const yearDays = [...new Set([...byDay.keys(), ...cardDays])].filter(inYear);
  const yearLongest = longestStreak(yearDays);
  const recap = useRecapNumbers({
    attempts: attempts ?? NO_ATTEMPTS,
    otherDays,
    problems,
    progress,
    retention: retentionOf(settings),
    today: day,
  });

  // 最近常卡在哪；不分清單，所有做過的題目都算
  const stuck = useMemo(
    () => summarizeStuck(attempts ?? [], (id) => catalog.byId.get(id), addDays(day, -STUCK_WINDOW_DAYS)),
    [attempts, catalog, day],
  );

  const showTree = attempts !== undefined && problems.length > 0;
  const defs = useInfoToggle(rich(t.words.defs, { b: (text) => <b>{text}</b> }));
  const jumps = JUMPS.filter((j) => showTree || j.id !== 'algorithm-tree');

  return (
    <div className="page">
      <PageHead title={t.progress.title}>
        <nav aria-label={t.progress.jumpLabel}>
          <ul className="jump-links">
            {jumps.map((j) => (
              <li key={j.id}>
                <Link to={{ hash: `#${j.id}` }} replace onClick={() => openFold(j.id)}>
                  {t.progress.jumps[j.key]}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </PageHead>

      <div className="filters">
        <label className="field" style={{ flex: '0 1 220px' }}>
          <span className="field-label">{t.progress.list}</span>
          <select className="select" value={list} onChange={(e) => setListChoice(e.target.value as ListFilter)}>
            {LIST_FILTERS.map((id) => (
              <option key={id} value={id}>
                {t.lists.labels[id]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="stack">
        <section className="sheet overview" aria-label={t.progress.overview}>
          {/* 做過、會了、已熟練是什麼意思：收在右上角的 ⓘ */}
          {defs.button}
          <div className="stat-line">
            <div className="stat">
              <p className="stat-label">{t.words.attempted}</p>
              <p className="stat-value">
                {started}
                <small>/ {problems.length}</small>
              </p>
            </div>
            <div className="stat">
              <p className="stat-label">{t.words.ready}</p>
              <p className="stat-value">
                {ready}
                <Unit text={t.progress.unitProblems} />
              </p>
            </div>
            <div className="stat">
              <p className="stat-label">{t.words.mastered}</p>
              <p className="stat-value">
                {mastered}
                <Unit text={t.progress.unitProblems} />
              </p>
            </div>
            <div className="stat">
              <p className="stat-label">{t.progress.streak}</p>
              <p className="stat-value">
                {streak}
                <Unit text={t.progress.unitDays} />
              </p>
            </div>
          </div>
          {defs.panel}
        </section>

        {showTree && (
          <AlgorithmTree problems={problems} progress={progress} attempts={attempts} today={day} share={{ streak, recap }} />
        )}
        <ExplainProgressSheet mocks={mocks ?? NO_MOCKS} />
        <ReadinessSheet problems={problems} all={catalog.problems} progress={progress} meta={meta} today={day} />
        <StuckSummary attempts={stuck.attempts} reasons={stuck.reasons} days={STUCK_WINDOW_DAYS} />
        <PatternSheet problems={problems} progress={progress} today={day} list={list} />

        <WeeklyRecap recap={recap} fold={fold('weekly-recap')} />

        <Sheet title={t.progress.weeklyTitle} id="weekly" fold={fold('weekly')} info={t.progress.weeklyNote}>
          <div className="sheet-body">
            <WeeklyChart weeks={weeks} />
          </div>
        </Sheet>

        <Sheet title={t.progress.heatmapTitle(yearSessions)} id="heatmap" fold={fold('heatmap')} note={t.progress.heatmapNote(yearDays.length, yearLongest)}>
          <div className="sheet-body">
            <ActivityHeatmap counts={byDay} cardDays={cardDays} today={day} weeks={HEATMAP_WEEKS} />
          </div>
        </Sheet>

        <CompanionSheet />
      </div>
    </div>
  );
}

/** 數字後的單位；英文不需要單位時就不輸出 */
function Unit({ text }: { text: string }) {
  return text ? <small>{text}</small> : null;
}
