import { randomBytes } from 'node:crypto';
import { and, eq, gt, isNotNull, isNull, lt, or } from 'drizzle-orm';
import type { Database, Executor } from '../db/client';
import { passwordResets, sessions, users } from '../db/schema';
import { revokeAllApiTokens } from '../personalApi/tokens';
import { hashPassword } from './password';
import { sessionId } from './sessions';

/** 重設連結的有效時間 */
export const RESET_TTL_MS = 60 * 60 * 1000;

export function newResetToken(): string {
  return randomBytes(32).toString('base64url');
}

/** 產生重設連結用的 token；資料庫只存雜湊 */
export async function createReset(db: Executor, userId: string, now = new Date()): Promise<{ token: string; expiresAt: Date }> {
  const token = newResetToken();
  const expiresAt = new Date(now.getTime() + RESET_TTL_MS);
  // 同一個帳號只留最新的一張，之前寄出的連結立刻失效
  await db.delete(passwordResets).where(eq(passwordResets.userId, userId));
  await db.insert(passwordResets).values({ id: sessionId(token), userId, expiresAt });
  return { token, expiresAt };
}

/**
 * 用重設連結換新密碼：檢查 token 沒過期也沒用過，換掉密碼雜湊，
 * 標記 token 已使用，並登出這個帳號在所有裝置上的登入。
 * 算密碼雜湊要一點時間，同時用同一個連結的兩個請求都會先查到 token 還沒用過；
 * 所以在交易裡用一句 UPDATE 搶下 token（沒用過、沒過期才改得到），只有搶到的那個請求換得了密碼。
 */
export async function consumeReset(db: Database, token: string, password: string, now = new Date()): Promise<string | null> {
  const id = sessionId(token);
  // 先用便宜的查詢擋掉不能用的 token，不用為了它們算雜湊
  const [found] = await db.select({ usedAt: passwordResets.usedAt, expiresAt: passwordResets.expiresAt }).from(passwordResets).where(eq(passwordResets.id, id)).limit(1);
  if (!found || found.usedAt !== null || found.expiresAt.getTime() <= now.getTime()) return null;

  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(passwordResets)
      .set({ usedAt: now })
      .where(and(eq(passwordResets.id, id), isNull(passwordResets.usedAt), gt(passwordResets.expiresAt, now)))
      .returning({ userId: passwordResets.userId });
    if (!claimed) return null;
    await tx.update(users).set({ passwordHash }).where(eq(users.id, claimed.userId));
    await tx.delete(sessions).where(eq(sessions.userId, claimed.userId));
    // 帳號可能被別人用過：他產生的個人 API 金鑰也一起作廢
    await revokeAllApiTokens(tx, claimed.userId, now);
    return claimed.userId;
  });
}

/** 清掉過期或已經用過的紀錄 */
export async function deleteStaleResets(db: Executor, now = new Date()): Promise<void> {
  await db.delete(passwordResets).where(or(lt(passwordResets.expiresAt, now), isNotNull(passwordResets.usedAt)));
}
