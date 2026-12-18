import type { SettingsRecord } from '../store/db';

/**
 * 還沒改過設定時的預設值。放在這個沒有 Dexie 的檔案裡，伺服器算今天的計畫（buildDailyPlan）也用得到；
 * src/store/db.ts 從這裡轉出去，網頁照舊從那裡拿
 */
export const DEFAULT_SETTINGS: SettingsRecord = {
  key: 'app',
  activeList: 'neetcode150',
  dailyNew: 3,
  language: 'python',
};
