import { useMemo } from 'react';
import type { PatternId } from '../data/patterns';
import type { Problem } from '../data/problems';
import { inNewOrder, newOrderOf, problemsInList, skipPremium } from '../lib/catalog';
import { adaptDifficulty, pickNewProblems, STRUGGLE_DAYS, stricterCap, strugglingPatterns, type NewPick } from '../lib/daily';
import { addDays, type Day } from '../lib/dates';
import { newProblemsStartedOn, problemsStartedOn } from '../lib/stats';
import { useAttempts, useCatalog, useProgressMap, useSettings, useToday } from './queries';
import { useSprint } from './sprint';

/** 自動調整難度要跟使用者說的事；沒有要說的是 undefined */
export interface AdaptNote {
  state: 'easier' | 'easierTopUp' | 'ready';
  solo: number;
  total: number;
}

export interface NewProblemPlan {
  /** 目前的清單，照新題的順序（照題型或 Grind 建議的順序），已經跳過 Premium */
  listProblems: Problem[];
  /** 今天還沒做的新題（衝刺時照衝刺的順序） */
  picks: NewPick[];
  /** 今天開始的新題數（不管從哪裡開始的都算） */
  startedToday: number;
  /** 清單裡還沒碰過的題數 */
  untouched: number;
  /** 按「再來一題」還有題可以加 */
  moreAvailable: boolean;
  adapt?: AdaptNote;
  /** 專攻一個題型時，今天排到了那個題型的題（沒排到表示那個題型做完了） */
  focusPicked: boolean;
}

/**
 * 今天的新題：今天頁列出來，複習頁做完時「下一步」也用它（所以兩頁說的第一題一樣）。
 * extraToday 是今天按「再來一題」多加的題數（只有今天頁有）
 */
export function useNewProblemPlan(extraToday = 0): NewProblemPlan {
  const day = useToday();
  const settings = useSettings();
  const catalog = useCatalog();
  const { progress } = useProgressMap();
  const attempts = useAttempts();
  const sprint = useSprint();
  /** 衝刺中今天的計畫；面試當天和之後沒有 */
  const sprintDay = sprint && sprint.daysLeft > 0 ? sprint.plan.days[0] : null;

  const newOrder = newOrderOf(settings);
  const listProblems = useMemo(
    () => skipPremium(inNewOrder(problemsInList(catalog, settings.activeList), newOrder), settings.skipPremium, (id) => progress.has(id)),
    [catalog, settings.activeList, newOrder, settings.skipPremium, progress],
  );
  // 不管是從今天頁、題庫還是「記錄其他題目」開始的新題，都算進每天的目標
  const startedToday = newProblemsStartedOn(attempts ?? [], day);
  const newRemaining = Math.max(0, settings.dailyNew + extraToday - startedToday);
  // 最近常卡住的題型，和每個題型最後一次練習的日子（穿插時挑最久沒碰的）
  const struggling = useMemo(
    () => strugglingPatterns(attempts ?? [], (id) => catalog.byId.get(id), addDays(day, -STRUGGLE_DAYS), day),
    [attempts, catalog, day],
  );
  const lastPracticed = useMemo(() => {
    const last = new Map<PatternId, Day>();
    for (const state of progress.values()) {
      const pattern = catalog.byId.get(state.problemId)?.pattern;
      if (pattern && (last.get(pattern) ?? '') < state.lastDay) last.set(pattern, state.lastDay);
    }
    return last;
  }, [progress, catalog]);
  // 用今天開始時的狀態排今天的新題：今天才第一次練的題目當作還沒做過，做完一題清單才不會整個換掉。
  // 今天標記「以前刷過」的題目不算練習，照樣當作做過
  const practicedFirstToday = useMemo(() => new Set(problemsStartedOn(attempts ?? [], day)), [attempts, day]);
  // 最近 Medium 常要看提示時，今天少排 Medium（設定可以關）；只會比使用者設的上限更嚴
  const adaptation = useMemo(
    () => adaptDifficulty(attempts ?? [], (id) => catalog.byId.get(id), day, settings.dailyNew),
    [attempts, catalog, day, settings.dailyNew],
  );
  const adaptive = (settings.adaptiveDifficulty ?? true) && !sprint;
  const adaptiveMedium = adaptive ? stricterCap(settings.maxMedium, adaptation.maxMedium) : settings.maxMedium;
  const dayPlan = pickNewProblems({
    list: listProblems,
    started: (id) => progress.has(id) && !practicedFirstToday.has(id),
    count: settings.dailyNew + extraToday,
    mode: settings.newMode ?? 'mixed',
    focus: settings.focusPattern,
    struggling,
    lastPracticed,
    grindOrder: newOrder === 'grind',
    maxMedium: adaptiveMedium,
    maxHard: adaptive ? stricterCap(settings.maxHard, adaptation.maxHard) : settings.maxHard,
    // Easy 不夠補滿時，Medium 放寬回自己設的上限，題數才不會變少
    relaxedMaxMedium: adaptiveMedium !== settings.maxMedium ? (settings.maxMedium ?? Infinity) : undefined,
  });
  const toppedUp = dayPlan.some((pick) => pick.reason === 'topUp');
  const adapt: AdaptNote | undefined =
    adaptive && adaptation.state === 'easier'
      ? { state: toppedUp ? 'easierTopUp' : 'easier', solo: adaptation.solo, total: adaptation.total }
      : adaptive && adaptation.state === 'ready' && settings.maxMedium !== undefined && settings.maxMedium < settings.dailyNew
        ? { state: 'ready', solo: adaptation.solo, total: adaptation.total }
        : undefined;
  // 衝刺時照衝刺的順序（公司題、還沒碰過的題型優先），數量照每天的時間
  const picks: NewPick[] =
    sprint && sprintDay
      ? sprint.plan.queue.slice(0, sprintDay.newProblems.length + extraToday).map((pick) => ({ problem: pick.problem, reason: 'next' }))
      : dayPlan.filter((pick) => !progress.has(pick.problem.id)).slice(0, newRemaining);
  const untouched = listProblems.filter((p) => !progress.has(p.id)).length;
  const moreAvailable = sprint && sprintDay ? sprint.plan.queue.length > picks.length : untouched > picks.length;

  return {
    listProblems,
    picks,
    startedToday,
    untouched,
    moreAvailable,
    adapt,
    focusPicked: dayPlan.some((pick) => pick.reason === 'focus'),
  };
}
