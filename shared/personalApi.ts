import { z } from 'zod';
import { ATTEMPT_MODES, DIFFICULTIES, LIST_IDS, PATTERN_IDS, RATING_IDS, STUCK_REASONS } from './constants';

// 個人 API：讓自己的程式（例如桌面的 To-Do）用金鑰讀刷題紀錄。只能讀，不能改；說明在 docs/api.md。
// 伺服器（server/src/personalApi/）、設定畫面和測試用的假資料（docs/api-examples/）都照這裡的格式。

/** 金鑰的開頭，一看就知道是這個 App 的金鑰（也方便秘密掃描工具認出來） */
export const API_TOKEN_PREFIX = 'lcc_';

/**
 * 金鑰能讀的範圍。stats:read 是第二階段的 GET /api/v1/stats 用的，先保留：現在可以勾，端點回 501
 */
export const API_SCOPES = ['today:read', 'attempts:read', 'stats:read'] as const;
export type ApiScope = (typeof API_SCOPES)[number];

/** 一個帳號同時能有幾把還能用的金鑰 */
export const MAX_API_TOKENS = 5;

/** 金鑰多久到期（天）；不提供永久的金鑰，忘了作廢也會自己失效 */
export const API_TOKEN_DAYS = [30, 90, 365] as const;
export const DEFAULT_API_TOKEN_DAYS = 90;

/** 每把金鑰每分鐘最多幾次 */
export const API_RATE_PER_MINUTE = 60;

/** 沒帶 tz 時用的時區 */
export const DEFAULT_TIME_ZONE = 'America/New_York';

/** 練習紀錄一頁幾筆：沒帶 limit 時、最多 */
export const ATTEMPTS_PAGE_DEFAULT = 100;
export const ATTEMPTS_PAGE_MAX = 500;

/** 回應格式的版本；不相容的改動才會變 */
export const PERSONAL_API_VERSION = 1;

export const apiTokenNameSchema = z.string().trim().min(1).max(60);

export const createApiTokenSchema = z.object({
  name: apiTokenNameSchema,
  scopes: z
    .array(z.enum(API_SCOPES))
    .min(1)
    .max(API_SCOPES.length)
    .refine((scopes) => new Set(scopes).size === scopes.length, 'Scopes must not repeat'),
  expiresInDays: z.literal([...API_TOKEN_DAYS]),
});
export type CreateApiTokenRequest = z.infer<typeof createApiTokenSchema>;

/** 設定畫面看到的一把金鑰；金鑰本身只在產生時給一次，之後只看得到開頭幾個字 */
export interface ApiTokenInfo {
  id: string;
  name: string;
  /** 金鑰的開頭（例如 lcc_Ab3d），用來分辨是哪一把 */
  prefix: string;
  scopes: ApiScope[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}

export interface ApiTokenListResponse {
  tokens: ApiTokenInfo[];
}

export interface CreateApiTokenResponse {
  /** 完整的金鑰；只有這一次看得到 */
  token: string;
  info: ApiTokenInfo;
}

// ---------- 回應的格式（文件、假資料和測試都用這幾個 schema 檢查） ----------

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoTime = z.iso.datetime({ offset: true });

/** 每個回應都有：什麼時候算的、根據哪一版的資料 */
const freshness = {
  apiVersion: z.literal(PERSONAL_API_VERSION),
  /** 伺服器算這個回應的時間 */
  generatedAt: isoTime,
  /** 這個帳號在伺服器上的資料版本；有新的同步（新增、修改、刪除）就會變大。不透明的字串，只拿來比較是否相同 */
  dataVersion: z.string().regex(/^\d+$/),
};

const problemRefSchema = z.object({
  id: z.number().int().positive(),
  title: z.string(),
  slug: z.string(),
  url: z.url(),
  difficulty: z.enum(DIFFICULTIES),
  premium: z.boolean(),
  /** 自己新增的題目 */
  custom: z.boolean(),
  /** 題型；新題只有在設定裡打開「直接顯示題型」時才有（面試時沒人告訴你題型） */
  pattern: z.enum(PATTERN_IDS).optional(),
});

export const REVIEW_STATUSES = ['due', 'overdue', 'confirm', 'sprintEarly'] as const;

const reviewItemSchema = problemRefSchema.extend({
  /** 排程上到期的那天；sprintEarly 的題目還沒到期 */
  dueOn: day,
  /** 逾期幾天；今天到期是 0 */
  overdueDays: z.number().int().min(0),
  /**
   * due：今天到期；overdue：逾期；confirm：上次寫得不順，提早拉回來確認（不算逾期）；
   * sprintEarly：衝刺中，面試那天會忘記，提前到今天複習
   */
  status: z.enum(REVIEW_STATUSES),
  /** 上次看了提示或解答：這次要不看筆記從頭寫到通過 */
  rewrite: z.boolean(),
  lastRating: z.enum(RATING_IDS),
  lastPracticedOn: day,
});

const NEW_PICK_REASONS = ['next', 'mix', 'reinforce', 'focus', 'topUp'] as const;

const newItemSchema = problemRefSchema.extend({
  /** next：照清單的順序；mix：穿插別的題型；reinforce：常卡住的題型再補一題；focus：專攻的題型；topUp：Easy 不夠時補的 Medium */
  reason: z.enum(NEW_PICK_REASONS),
});

const activitySchema = z.object({
  /** 今天有打卡（題目、微複習、行為面試開口練習都算，跟連續天數一樣） */
  practiced: z.boolean(),
  portions: z.number().int().min(0),
  /** 今天真的寫了程式（練習、複習、完整模擬；不含只回想和標記以前刷過的） */
  codingPracticed: z.boolean(),
  coding: z.object({
    problems: z.number().int().min(0),
    attempts: z.number().int().min(0),
    solo: z.number().int().min(0),
    hint: z.number().int().min(0),
    solution: z.number().int().min(0),
    notYet: z.number().int().min(0),
  }),
  recalled: z.number().int().min(0),
  cards: z.object({ reviews: z.number().int().min(0), rounds: z.number().int().min(0) }),
  speaking: z.object({
    explanations: z.number().int().min(0),
    mockInterviews: z.number().int().min(0),
    behavioral: z.number().int().min(0),
  }),
  /** 今天標記以前刷過的題數：不算練習 */
  imported: z.number().int().min(0),
});

export const todayResponseSchema = z.object({
  ...freshness,
  /** 用哪個時區算「今天」（IANA，例如 America/New_York） */
  timezone: z.string(),
  /** 那個時區的今天 */
  date: day,
  /** 這個時區的今天在什麼時候結束；過了這個時間要重新拿 */
  dayEndsAt: isoTime,
  activity: activitySchema,
  streak: z.object({
    /** 連續天數；今天還沒練時算到昨天 */
    days: z.number().int().min(0),
    freezes: z.number().int().min(0),
    /** 保護用完、還在補簽期限內的日子：期限（deadline）以前多練一份就補上 */
    pendingMakeUps: z.array(z.object({ day, deadline: day })),
  }),
  reviews: z.object({
    /** 今天要複習的題，跟 App 的今天頁同一個順序 */
    items: z.array(reviewItemSchema),
    /** 到期（含逾期）的總題數，包括超過每天上限、留到之後的 */
    dueTotal: z.number().int().min(0),
    /** 超過每天上限、留到之後的題數 */
    later: z.number().int().min(0),
    /** 今天已經複習了幾題 */
    doneToday: z.number().int().min(0),
    /** 每天最多複習幾題；沒設定是 null（不限） */
    dailyCap: z.number().int().min(0).nullable(),
  }),
  newProblems: z.object({
    /** 今天還沒開始的新題 */
    items: z.array(newItemSchema),
    /** 設定的每天新題數（衝刺中改照衝刺的計畫） */
    dailyGoal: z.number().int().min(0),
    /** 今天已經開始的新題數 */
    startedToday: z.number().int().min(0),
    /** 清單裡還沒碰過的題數 */
    untouched: z.number().int().min(0),
    list: z.enum(LIST_IDS),
    /** 自動調整難度：最近 Medium 常要看提示，今天少排 Medium */
    easierToday: z.boolean(),
  }),
  /** 面試衝刺；沒有衝刺是 null */
  sprint: z
    .object({
      interviewDate: day,
      /** 距離面試幾天；0 是面試當天，負的是已經過了 */
      daysLeft: z.number().int(),
      /** learn：還在排新題；review：最後幾天只複習；面試當天和之後是 null */
      phase: z.enum(['learn', 'review']).nullable(),
      /** 今天能用的分鐘；面試當天和之後是 null */
      minutesToday: z.number().int().min(0).nullable(),
    })
    .nullable(),
});
export type TodayResponse = z.infer<typeof todayResponseSchema>;

const STUCK_KIND_IDS = [...STUCK_REASONS, 'time'] as const;

const liveAttemptSchema = z.object({
  /** 這筆紀錄的識別碼（跨裝置不變） */
  uid: z.uuid(),
  deleted: z.literal(false),
  /** 這筆紀錄最後一次修改的時間（用戶端的時間） */
  changedAt: isoTime,
  problemId: z.number().int().positive(),
  /** 題庫裡找不到（例如刪掉的自訂題）是 null */
  title: z.string().nullable(),
  /** 練習那天（記錄的裝置的當地日期） */
  day,
  at: isoTime,
  mode: z.enum(ATTEMPT_MODES),
  /** 算不算真的練習：標記以前刷過的（mode 是 import）不算 */
  countsAsPractice: z.boolean(),
  /** 真的寫了程式：不是標記、不是只回想 */
  coding: z.boolean(),
  /** solo 自己解出、hint 看了提示、solution 看了解答、fail 還不懂 */
  rating: z.enum(RATING_IDS),
  minutes: z.number().int().positive().nullable(),
  /** 打開了幾層提示 */
  hints: z.number().int().min(0),
  sawSolution: z.boolean(),
  /** 卡在哪（舊紀錄的代號已經換成現在的種類） */
  stuck: z.array(z.enum(STUCK_KIND_IDS)),
  /** 在複習頁只回想、沒寫程式 */
  recalled: z.boolean(),
  /** 事後改過的時間；沒改過是 null */
  editedAt: isoTime.nullable(),
});

const deletedAttemptSchema = z.object({
  uid: z.uuid(),
  deleted: z.literal(true),
  changedAt: isoTime,
});

export const attemptItemSchema = z.discriminatedUnion('deleted', [liveAttemptSchema, deletedAttemptSchema]);
export type AttemptItem = z.infer<typeof attemptItemSchema>;

export const attemptsResponseSchema = z.object({
  ...freshness,
  /** 照伺服器寫入的順序：新增、修改和刪除都會在後面的頁再出現一次（同一個 uid 以最後一次為準） */
  items: z.array(attemptItemSchema),
  /** 下次從這裡接著拿；沒有新的變更時跟這次帶的一樣 */
  nextCursor: z.string().regex(/^\d+$/),
  /** 還有下一頁 */
  hasMore: z.boolean(),
});
export type AttemptsResponse = z.infer<typeof attemptsResponseSchema>;

/** 錯誤一律是這個格式；code 的意思見 docs/api.md */
export const apiErrorResponseSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
