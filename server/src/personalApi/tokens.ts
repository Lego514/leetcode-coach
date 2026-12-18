import { createHash, randomBytes } from 'node:crypto';
import { and, asc, count, eq, gt, isNull, lt, or } from 'drizzle-orm';
import { API_SCOPES, API_TOKEN_PREFIX, MAX_API_TOKENS, type ApiScope, type ApiTokenInfo, type CreateApiTokenRequest } from '../../../shared/personalApi';
import type { Executor } from '../db/client';
import { apiTokens } from '../db/schema';
import { HttpError } from '../http';

// 個人 API 的金鑰：32 個隨機位元組（base64url），前面加 lcc_。資料庫只存 SHA-256，
// 金鑰本身只在產生時回傳一次；外洩了就作廢再產生一把。金鑰只能讀，用它登入不了、也改不了資料。

const DAY_MS = 24 * 60 * 60 * 1000;
/** 設定畫面顯示的開頭：lcc_ 加 4 個字，夠分辨是哪一把，又猜不出金鑰 */
const PREFIX_LENGTH = API_TOKEN_PREFIX.length + 4;
/** 上次使用的時間不用每次都寫：差不到一分鐘就不更新 */
const LAST_USED_EVERY_MS = 60_000;

type TokenRow = typeof apiTokens.$inferSelect;

export function hashApiToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** 看起來像我們的金鑰：開頭對、長度合理，才去查資料庫 */
export function looksLikeApiToken(token: string): boolean {
  return token.startsWith(API_TOKEN_PREFIX) && token.length <= 100 && /^[A-Za-z0-9_-]+$/.test(token.slice(API_TOKEN_PREFIX.length));
}

function isScope(value: string): value is ApiScope {
  return (API_SCOPES as readonly string[]).includes(value);
}

export function toTokenInfo(row: TokenRow): ApiTokenInfo {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    scopes: row.scopes.filter(isScope),
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  };
}

/** 還能用的：沒作廢、還沒到期 */
const usable = (now: Date) => and(isNull(apiTokens.revokedAt), gt(apiTokens.expiresAt, now));

export async function listApiTokens(db: Executor, userId: string, now: Date): Promise<ApiTokenInfo[]> {
  const rows = await db
    .select()
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, userId), usable(now)))
    .orderBy(asc(apiTokens.createdAt));
  return rows.map(toTokenInfo);
}

/** 產生一把金鑰；還能用的已經有 MAX_API_TOKENS 把時拒絕 */
export async function createApiToken(
  db: Executor,
  userId: string,
  request: CreateApiTokenRequest,
  now: Date,
): Promise<{ token: string; info: ApiTokenInfo }> {
  const [{ active }] = await db
    .select({ active: count() })
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, userId), usable(now)));
  if (Number(active) >= MAX_API_TOKENS) {
    throw new HttpError(409, 'too_many_tokens', `You can have up to ${MAX_API_TOKENS} keys; revoke one first`);
  }
  const token = `${API_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
  const [row] = await db
    .insert(apiTokens)
    .values({
      userId,
      name: request.name,
      tokenHash: hashApiToken(token),
      prefix: token.slice(0, PREFIX_LENGTH),
      scopes: [...request.scopes],
      createdAt: now,
      expiresAt: new Date(now.getTime() + request.expiresInDays * DAY_MS),
    })
    .returning();
  return { token, info: toTokenInfo(row) };
}

/** 作廢一把金鑰；只能作廢自己的，別人的當作找不到 */
export async function revokeApiToken(db: Executor, userId: string, id: string, now: Date): Promise<boolean> {
  const revoked = await db
    .update(apiTokens)
    .set({ revokedAt: now })
    .where(and(eq(apiTokens.id, id), eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
    .returning({ id: apiTokens.id });
  return revoked.length > 0;
}

/** 重設密碼時作廢這個帳號所有的金鑰：帳號可能被別人拿走過，金鑰也可能是他產生的 */
export async function revokeAllApiTokens(db: Executor, userId: string, now: Date): Promise<void> {
  await db
    .update(apiTokens)
    .set({ revokedAt: now })
    .where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)));
}

export type TokenCheck =
  | { ok: true; tokenId: string; userId: string; scopes: ApiScope[] }
  | { ok: false; reason: 'invalid' | 'expired' };

/** 用金鑰找帳號：找不到或作廢了是 invalid，過期是 expired；順便記下上次使用的時間 */
export async function checkApiToken(db: Executor, token: string, now: Date): Promise<TokenCheck> {
  if (!looksLikeApiToken(token)) return { ok: false, reason: 'invalid' };
  const [row] = await db
    .select()
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, hashApiToken(token)), isNull(apiTokens.revokedAt)))
    .limit(1);
  if (!row) return { ok: false, reason: 'invalid' };
  if (row.expiresAt.getTime() <= now.getTime()) return { ok: false, reason: 'expired' };
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() >= LAST_USED_EVERY_MS) {
    await db
      .update(apiTokens)
      .set({ lastUsedAt: now })
      .where(and(eq(apiTokens.id, row.id), or(isNull(apiTokens.lastUsedAt), lt(apiTokens.lastUsedAt, new Date(now.getTime() - LAST_USED_EVERY_MS)))));
  }
  return { ok: true, tokenId: row.id, userId: row.userId, scopes: row.scopes.filter(isScope) };
}
