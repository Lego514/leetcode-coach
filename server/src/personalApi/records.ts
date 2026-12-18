import { and, eq, inArray, max } from 'drizzle-orm';
import type { Collection } from '../../../shared/constants';
import { COLLECTION_SCHEMAS, type CollectionData } from '../../../shared/protocol';
import type { Problem } from '../../../src/data/problems';
import type { AttemptRecord, MockRecord, SettingsRecord } from '../../../src/store/db';
import type { Executor } from '../db/client';
import { records } from '../db/schema';

// 把同步上來的紀錄（records 表）換成網頁 IndexedDB 裡的樣子，buildDailyPlan 才能用同一套算法。
// 換法跟網頁收到同步時一樣（src/store/tracking.ts 的 applyRemote）：key 是 uid 或題號，data 是其他欄位。
// 只讀算今天的計畫要的集合；筆記、白板、故事、逐字稿這些不讀、也不回傳。

/** 算今天的計畫要的集合 */
const PLAN_COLLECTIONS = ['attempts', 'mocks', 'customProblems', 'settings', 'meta', 'cardReviews', 'rehearsals'] as const satisfies readonly Collection[];

export interface PlanRecords {
  settings: SettingsRecord | undefined;
  customProblems: Problem[];
  attempts: AttemptRecord[];
  /** 講解紀錄只用來算排程（講得清楚才算已熟練、很快解出又講清楚算 Easy），逐字稿和 AI 回饋不會回傳 */
  mocks: (Omit<MockRecord, 'audio'> & { problemId: number })[];
  companies: Map<number, readonly string[]>;
  cardReviews: { day: string }[];
  rehearsals: { day: string }[];
  /** 格式不對、略過的紀錄數（舊版本留下的資料）；只用來記 log */
  skipped: number;
}

function parse<C extends Collection>(collection: C, data: unknown): CollectionData[C] | undefined {
  const parsed = COLLECTION_SCHEMAS[collection].data.safeParse(data);
  return parsed.success ? (parsed.data as CollectionData[C]) : undefined;
}

type PlanCollection = (typeof PLAN_COLLECTIONS)[number];

/** 讀這個帳號的紀錄（刪掉的不算）；collections 可以只讀其中幾個，例如只要自訂題目的題名 */
export async function loadPlanRecords(db: Executor, userId: string, collections: readonly PlanCollection[] = PLAN_COLLECTIONS): Promise<PlanRecords> {
  const rows = await db
    .select({ collection: records.collection, key: records.key, data: records.data })
    .from(records)
    .where(and(eq(records.userId, userId), eq(records.deleted, false), inArray(records.collection, [...collections])));
  const result: PlanRecords = {
    settings: undefined,
    customProblems: [],
    attempts: [],
    mocks: [],
    companies: new Map(),
    cardReviews: [],
    rehearsals: [],
    skipped: 0,
  };
  for (const { collection, key, data } of rows) {
    const ok = addRecord(result, collection as PlanCollection, key, data);
    if (!ok) result.skipped += 1;
  }
  return result;
}

function addRecord(result: PlanRecords, collection: PlanCollection, key: string, data: unknown): boolean {
  switch (collection) {
    case 'attempts': {
      const attempt = parse('attempts', data);
      if (!attempt) return false;
      result.attempts.push({ ...attempt, uid: key });
      return true;
    }
    case 'mocks': {
      const mock = parse('mocks', data);
      if (!mock) return false;
      result.mocks.push({ ...mock, uid: key });
      return true;
    }
    case 'customProblems': {
      const problem = parse('customProblems', data);
      if (!problem) return false;
      result.customProblems.push({ ...problem, id: Number(key), custom: true });
      return true;
    }
    case 'settings': {
      const settings = parse('settings', data);
      if (!settings) return false;
      result.settings = { ...settings, key: 'app' };
      return true;
    }
    case 'meta': {
      const meta = parse('meta', data);
      if (!meta) return false;
      result.companies.set(Number(key), meta.companies);
      return true;
    }
    case 'cardReviews': {
      const review = parse('cardReviews', data);
      if (!review) return false;
      result.cardReviews.push({ day: review.day });
      return true;
    }
    case 'rehearsals': {
      const rehearsal = parse('rehearsals', data);
      if (!rehearsal) return false;
      result.rehearsals.push({ day: rehearsal.day });
      return true;
    }
  }
}

/** 這個帳號在伺服器上的資料版本：所有紀錄（含刪除標記）裡最大的版本號；什麼都沒有是 0 */
export async function dataVersionOf(db: Executor, userId: string): Promise<string> {
  const [row] = await db.select({ version: max(records.version) }).from(records).where(eq(records.userId, userId));
  return String(row?.version ?? 0);
}
