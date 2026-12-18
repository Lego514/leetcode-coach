import type { SprintState } from '../lib/dailyPlan';
import { useDailyPlan } from './dailyPlan';

export type { SprintState };

/** 目前的衝刺和照現在的進度算出來的計畫；沒有衝刺或資料還沒載入時是 null（算法在 src/lib/dailyPlan.ts） */
export function useSprint(): SprintState | null {
  return useDailyPlan().sprint;
}
