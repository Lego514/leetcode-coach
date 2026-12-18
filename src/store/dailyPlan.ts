import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { buildDailyPlan, type DailyPlan } from '../lib/dailyPlan';
import { db } from './db';
import { useAttempts, useMetaMap, useProgressMap, useSettings, useToday } from './queries';

/**
 * 今天的計畫（src/lib/dailyPlan.ts 的 buildDailyPlan），用這個瀏覽器裡的紀錄和已經算好的排程。
 * 給 To-Do 讀的 API 用同一個函式、從同步上去的紀錄算，兩邊說的題目一樣。
 * extraNew 是今天頁按「再來一題」多加的新題，extraReviews 是複習頁多加的複習上限
 */
export function useDailyPlan({ extraNew = 0, extraReviews = 0 }: { extraNew?: number; extraReviews?: number } = {}): DailyPlan {
  const today = useToday();
  const settings = useSettings();
  const custom = useLiveQuery(() => db.customProblems.toArray(), []);
  const { progress, loaded } = useProgressMap();
  const attempts = useAttempts();
  const meta = useMetaMap();

  return useMemo(() => {
    const companies = new Map([...meta].map(([id, row]) => [id, row.companies]));
    // 紀錄還沒讀完時先不算衝刺（跟以前的 useSprint 一樣），不然會照空的進度排一次
    const ready = loaded && attempts !== undefined;
    return buildDailyPlan({
      today,
      settings: ready ? settings : { ...settings, sprint: undefined },
      customProblems: custom ?? [],
      attempts: attempts ?? [],
      companies,
      progress,
      extraNew,
      extraReviews,
    });
  }, [today, settings, custom, progress, loaded, attempts, meta, extraNew, extraReviews]);
}
