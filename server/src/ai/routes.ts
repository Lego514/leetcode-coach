import { and, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  behavioralFeedbackRequestSchema,
  feedbackRequestSchema,
  followUpGradeRequestSchema,
  followUpQuestionsRequestSchema,
  type AiOpenTo,
  type AiStatus,
  type BehavioralFeedbackResponse,
  type FeedbackResponse,
  type FollowUpGradeResponse,
  type FollowUpQuestionsResponse,
} from '../../../shared/protocol';
import { RateLimiter } from '../auth/rate-limit';
import { aiUsage } from '../db/schema';
import { HttpError, readJson, requireUser, type AppDeps, type AppEnv } from '../http';
import { FeedbackError, type BehavioralFeedbackGenerator, type FeedbackGenerator, type FollowUpGenerator, type Usage } from './feedback';

export interface AiOptions {
  generate: FeedbackGenerator;
  /** 行為面試的回饋；沒設定時這個功能顯示為沒開 */
  generateBehavioral?: BehavioralFeedbackGenerator;
  /** 面試官追問；沒設定時這個功能顯示為沒開 */
  followUp?: FollowUpGenerator;
  /** 每位使用者每天（UTC）最多呼叫幾次 */
  dailyLimit: number;
  /** 可以使用的帳號 email（小寫）；'*' 表示所有登入的帳號 */
  allowedEmails: string[] | '*';
}

export function isAllowed(ai: AiOptions, email: string): boolean {
  return ai.allowedEmails === '*' || ai.allowedEmails.includes(email.toLowerCase());
}

const MINUTE = 60 * 1000;

export function aiRoutes(deps: AppDeps, ai: AiOptions | undefined) {
  const { db } = deps;
  // 連續按按鈕時擋下來；每日上限另外存在資料庫，重新啟動也不會歸零
  const burstLimiter = new RateLimiter(5, MINUTE, () => deps.now().getTime());
  const today = () => deps.now().toISOString().slice(0, 10);

  async function usedToday(userId: string): Promise<number> {
    const [row] = await db
      .select({ requests: aiUsage.requests })
      .from(aiUsage)
      .where(and(eq(aiUsage.userId, userId), eq(aiUsage.day, today())));
    return row?.requests ?? 0;
  }

  // 只說開給誰（所有帳號、名單上的、沒開），不說名單上有誰
  const openTo: AiOpenTo = { openTo: ai === undefined ? 'nobody' : ai.allowedEmails === '*' ? 'everyone' : 'invited' };

  const routes = new Hono<AppEnv>()
    .get('/open-to', (c) => c.json(openTo))
    .get('/status', requireUser(deps), async (c) => {
      const user = c.get('user');
      const allowed = ai !== undefined && isAllowed(ai, user.email);
      const body: AiStatus = {
        available: allowed,
        ...(ai === undefined ? { reason: 'not_configured' as const } : allowed ? {} : { reason: 'not_allowed' as const }),
        dailyLimit: allowed ? ai.dailyLimit : 0,
        usedToday: await usedToday(user.id),
      };
      return c.json(body);
    })
    .post('/explanation-feedback', requireUser(deps), async (c) => {
      const options = checkAccess(c.get('user'));
      const request = await readJson(c, feedbackRequestSchema);
      const { feedback, usedToday } = await withQuota(c.get('user').id, options, () => options.generate(request));
      const body: FeedbackResponse = { feedback, usedToday, dailyLimit: options.dailyLimit };
      return c.json(body);
    })
    .post('/behavioral-feedback', requireUser(deps), async (c) => {
      const options = checkAccess(c.get('user'));
      const generate = options.generateBehavioral;
      if (!generate) throw new HttpError(503, 'ai_unavailable', 'Behavioral feedback is not configured on this server');
      const request = await readJson(c, behavioralFeedbackRequestSchema);
      const { feedback, usedToday } = await withQuota(c.get('user').id, options, () => generate(request));
      const body: BehavioralFeedbackResponse = { feedback, usedToday, dailyLimit: options.dailyLimit };
      return c.json(body);
    })
    .post('/follow-up-questions', requireUser(deps), async (c) => {
      const options = checkAccess(c.get('user'));
      const followUp = requireFollowUp(options);
      const request = await readJson(c, followUpQuestionsRequestSchema);
      const { feedback: questions, usedToday } = await withQuota(c.get('user').id, options, () => followUp.ask(request));
      const body: FollowUpQuestionsResponse = { questions, usedToday, dailyLimit: options.dailyLimit };
      return c.json(body);
    })
    .post('/follow-up-grade', requireUser(deps), async (c) => {
      const options = checkAccess(c.get('user'));
      const followUp = requireFollowUp(options);
      const request = await readJson(c, followUpGradeRequestSchema);
      const { feedback: grade, usedToday } = await withQuota(c.get('user').id, options, () => followUp.grade(request));
      const body: FollowUpGradeResponse = { grade, usedToday, dailyLimit: options.dailyLimit };
      return c.json(body);
    });
  return routes;

  function requireFollowUp(options: AiOptions): FollowUpGenerator {
    if (!options.followUp) throw new HttpError(503, 'ai_unavailable', 'Follow-up questions are not configured on this server');
    return options.followUp;
  }

  /** 有設定 AI、這個帳號在允許名單，而且沒有連續狂按 */
  function checkAccess(user: { id: string; email: string }): AiOptions {
    if (!ai) throw new HttpError(503, 'ai_unavailable', 'AI feedback is not configured on this server');
    if (!isAllowed(ai, user.email)) {
      throw new HttpError(403, 'ai_not_allowed', 'AI feedback is not enabled for this account');
    }
    const burst = burstLimiter.hit(user.id);
    if (!burst.allowed) {
      throw new HttpError(429, 'rate_limited', 'Too many requests, try again later', {
        'Retry-After': String(burst.retryAfterSec),
      });
    }
    return ai;
  }

  /** 先佔用一次每日額度再呼叫 Claude；失敗的請求不算次數，但已經產生的 token 照樣記下來 */
  async function withQuota<T>(
    userId: string,
    options: AiOptions,
    run: () => Promise<{ feedback: T; usage: Usage }>,
  ): Promise<{ feedback: T; usedToday: number }> {
    const day = today();
    // 已經用完時不會寫入任何資料
    const reserved = await db
      .insert(aiUsage)
      .values({ userId, day, requests: 1 })
      .onConflictDoUpdate({
        target: [aiUsage.userId, aiUsage.day],
        set: { requests: sql`${aiUsage.requests} + 1` },
        setWhere: sql`${aiUsage.requests} < ${options.dailyLimit}`,
      })
      .returning({ requests: aiUsage.requests });
    if (reserved.length === 0) {
      throw new HttpError(429, 'ai_quota_exceeded', `Daily limit of ${options.dailyLimit} reached`);
    }

    const addUsage = (requests: number, usage?: Usage) =>
      db
        .update(aiUsage)
        .set({
          requests: sql`${aiUsage.requests} + ${requests}`,
          inputTokens: sql`${aiUsage.inputTokens} + ${usage?.inputTokens ?? 0}`,
          outputTokens: sql`${aiUsage.outputTokens} + ${usage?.outputTokens ?? 0}`,
        })
        .where(and(eq(aiUsage.userId, userId), eq(aiUsage.day, day)));

    let result;
    try {
      result = await run();
    } catch (err) {
      await addUsage(-1, err instanceof FeedbackError ? err.usage : undefined);
      if (err instanceof FeedbackError) {
        const status = err.reason === 'busy' ? 503 : err.reason === 'refused' ? 422 : 502;
        throw new HttpError(status, 'ai_failed', err.message);
      }
      throw err;
    }
    await addUsage(0, result.usage);
    return { feedback: result.feedback, usedToday: reserved[0].requests };
  }
}