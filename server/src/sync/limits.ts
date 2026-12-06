/**
 * 每個帳號同步的上限。單筆紀錄本來就有大小限制，一次最多 500 筆；這裡管一個帳號總共能存多少、多常同步，
 * 免得有人用腳本一直寫新的 key，把資料庫（Neon 免費方案 0.5 GB）塞滿。
 * 示範資料（六週的練習、微複習、講解、故事和兩個白板）是 113 筆、約 24 KB，上限比正常使用高好幾百倍。
 */
export interface SyncLimits {
  /** 最多幾筆紀錄；刪掉的也算（刪除要留著同步給其他裝置） */
  maxRecords: number;
  /** 資料在資料庫裡最多佔幾個位元組（pg_column_size，壓縮後的大小） */
  maxBytes: number;
  /** 每分鐘最多同步幾次；第一次登入要分好幾頁下載，一分鐘幾十次是正常的 */
  perMinute: number;
}

export const SYNC_LIMITS: SyncLimits = {
  maxRecords: 50_000,
  maxBytes: 50 * 1024 * 1024,
  perMinute: 120,
};

export interface Usage {
  records: number;
  bytes: number;
}

/** 這次同步讓帳號超過上限了嗎：只看有變多的那一項，已經超過的帳號照樣能改小、刪掉 */
export function overLimit(before: Usage, after: Usage, limits: SyncLimits): boolean {
  return (after.records > limits.maxRecords && after.records > before.records) || (after.bytes > limits.maxBytes && after.bytes > before.bytes);
}
