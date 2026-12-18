import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { Hono, type MiddlewareHandler } from 'hono';
import {
  API_RATE_PER_MINUTE,
  ATTEMPTS_PAGE_DEFAULT,
  ATTEMPTS_PAGE_MAX,
  createApiTokenSchema,
  DEFAULT_TIME_ZONE,
  PERSONAL_API_VERSION,
  type ApiScope,
  type ApiTokenListResponse,
  type AttemptItem,
  type AttemptsResponse,
  type CreateApiTokenResponse,
} from '../../../shared/personalApi';
import { RateLimiter } from '../auth/rate-limit';
import { records } from '../db/schema';
import { clientIp, HttpError, readJson, requireUser, type AppDeps, type AppEnv } from '../http';
import { validTimeZone } from '../time';
import { dataVersionOf, loadPlanRecords } from './records';
import { buildTodayResponse, titlesOf, toAttemptItem, todayEtag } from './responses';
import { checkApiToken, createApiToken, listApiTokens, revokeApiToken } from './tokens';

// 個人 API（說明在 docs/api.md）：
// - /api/v1/*：用金鑰（Authorization: Bearer lcc_…）讀資料，只看金鑰、不看 cookie，所以不怕跨站請求；
//   不開 CORS，網頁上的別的網站讀不到，給本機的程式（例如桌面 To-Do 的 Node.js）呼叫。
// - /api/tokens/*：登入後在帳號頁管理金鑰（產生、列出、作廢），只認 session，用金鑰不能管理金鑰。

type ApiEnv = { Variables: { apiUserId: string } };

/** 同一個 IP 每分鐘最多幾次帶錯金鑰；超過先擋下，不用再查資料庫 */
const BAD_TOKEN_PER_MINUTE = 20;
/** 每個帳號每分鐘最多產生、作廢幾次金鑰 */
const MANAGE_PER_MINUTE = 10;
const MINUTE_MS = 60 * 1000;

const REALM = 'Bearer realm="LeetCode Coach"';

function unauthorized(code: 'unauthorized' | 'invalid_token' | 'token_expired', message: string): HttpError {
  const error = code === 'unauthorized' ? REALM : `${REALM}, error="invalid_token"`;
  return new HttpError(401, code, message, { 'WWW-Authenticate': error });
}

function requireToken(deps: AppDeps, scope: ApiScope, perToken: RateLimiter, badTokens: RateLimiter): MiddlewareHandler<ApiEnv> {
  return async (c, next) => {
    const ip = clientIp(c, deps);
    const blocked = badTokens.isLimited(ip);
    if (blocked.limited) {
      throw new HttpError(429, 'rate_limited', 'Too many requests with a wrong key, try again later', { 'Retry-After': String(blocked.retryAfterSec) });
    }
    const match = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '');
    if (!match) {
      badTokens.hit(ip);
      throw unauthorized('unauthorized', 'Send your key as Authorization: Bearer lcc_…');
    }
    const check = await checkApiToken(deps.db, match[1], deps.now());
    if (!check.ok) {
      badTokens.hit(ip);
      throw check.reason === 'expired'
        ? unauthorized('token_expired', 'This key has expired; create a new one in the app')
        : unauthorized('invalid_token', 'This key is wrong or has been revoked');
    }
    if (!check.scopes.includes(scope)) {
      throw new HttpError(403, 'insufficient_scope', `This key does not have the ${scope} scope`, {
        'WWW-Authenticate': `${REALM}, error="insufficient_scope", scope="${scope}"`,
      });
    }
    const hit = perToken.hit(check.tokenId);
    if (!hit.allowed) {
      throw new HttpError(429, 'rate_limited', `Up to ${API_RATE_PER_MINUTE} requests a minute per key`, { 'Retry-After': String(hit.retryAfterSec) });
    }
    c.set('apiUserId', check.userId);
    await next();
  };
}

/** 游標：上一頁最後一筆的版本號；沒帶是從頭 */
function parseCursor(value: string | undefined): number {
  if (value === undefined || value === '') return 0;
  if (!/^\d{1,15}$/.test(value)) throw new HttpError(400, 'invalid_request', 'cursor: use the nextCursor from the previous page');
  return Number(value);
}

function parseLimit(value: string | undefined): number {
  if (value === undefined || value === '') return ATTEMPTS_PAGE_DEFAULT;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > ATTEMPTS_PAGE_MAX) {
    throw new HttpError(400, 'invalid_request', `limit: a whole number from 1 to ${ATTEMPTS_PAGE_MAX}`);
  }
  return limit;
}

export function personalApiRoutes(deps: AppDeps) {
  const clock = () => deps.now().getTime();
  const perToken = new RateLimiter(API_RATE_PER_MINUTE, MINUTE_MS, clock);
  const badTokens = new RateLimiter(BAD_TOKEN_PER_MINUTE, MINUTE_MS, clock);
  const auth = (scope: ApiScope) => requireToken(deps, scope, perToken, badTokens);

  return new Hono<ApiEnv>()
    .get('/today', auth('today:read'), async (c) => {
      const timeZone = c.req.query('tz') ?? DEFAULT_TIME_ZONE;
      if (!validTimeZone(timeZone)) throw new HttpError(400, 'invalid_request', 'tz: use an IANA time zone such as America/New_York');
      const userId = c.get('apiUserId');
      // 先拿版本號再讀紀錄：讀的時候剛好有同步進來，下次的版本號會比較大，不會被當成沒變
      const dataVersion = await dataVersionOf(deps.db, userId);
      const planRecords = await loadPlanRecords(deps.db, userId);
      if (planRecords.skipped > 0) deps.log?.(`Personal API skipped ${planRecords.skipped} records in an old format`);
      const body = buildTodayResponse({ records: planRecords, now: deps.now(), timeZone, dataVersion });
      const etag = todayEtag(body);
      c.header('ETag', etag);
      if (c.req.header('if-none-match') === etag) return c.body(null, 304);
      return c.json(body);
    })

    .get('/attempts', auth('attempts:read'), async (c) => {
      const cursor = parseCursor(c.req.query('cursor'));
      const limit = parseLimit(c.req.query('limit'));
      const userId = c.get('apiUserId');
      const dataVersion = await dataVersionOf(deps.db, userId);
      // 跟同步一樣照伺服器的寫入順序（版本號）：新增、修改、刪除都會讓這筆紀錄排到後面再出現一次
      const rows = await deps.db
        .select({ key: records.key, data: records.data, deleted: records.deleted, updatedAt: records.updatedAt, version: records.version })
        .from(records)
        .where(and(eq(records.userId, userId), eq(records.collection, 'attempts'), gt(records.version, cursor)))
        .orderBy(asc(records.version))
        .limit(limit + 1);
      const page = rows.slice(0, limit);
      const titles = titlesOf((await loadPlanRecords(deps.db, userId, ['customProblems'])).customProblems);
      const items = page.map((row) => toAttemptItem(row, titles)).filter((item): item is AttemptItem => item !== null);
      const body: AttemptsResponse = {
        apiVersion: PERSONAL_API_VERSION,
        generatedAt: deps.now().toISOString(),
        dataVersion,
        items,
        nextCursor: String(page.length > 0 ? page[page.length - 1].version : cursor),
        hasMore: rows.length > limit,
      };
      return c.json(body);
    })

    // 第二階段：最近 30 天的統計（獨立完成率、提示使用率、寫題時間、弱點題型）。先保留網址和 scope
    .get('/stats', auth('stats:read'), () => {
      throw new HttpError(501, 'not_implemented', 'GET /api/v1/stats is planned for a later version');
    });
}

export function apiTokenRoutes(deps: AppDeps) {
  const limiter = new RateLimiter(MANAGE_PER_MINUTE, MINUTE_MS, () => deps.now().getTime());
  const limit = (userId: string) => {
    const hit = limiter.hit(userId);
    if (!hit.allowed) throw new HttpError(429, 'rate_limited', 'Too many key changes, try again later', { 'Retry-After': String(hit.retryAfterSec) });
  };

  return new Hono<AppEnv>()
    .use('*', requireUser(deps))
    .get('/', async (c) => {
      const tokens = await listApiTokens(deps.db, c.get('user').id, deps.now());
      return c.json({ tokens } satisfies ApiTokenListResponse);
    })
    .post('/', async (c) => {
      const userId = c.get('user').id;
      limit(userId);
      const request = await readJson(c, createApiTokenSchema);
      // 同一個帳號產生金鑰排隊，數量上限才不會被同時送出的請求繞過
      const created = await deps.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`api-tokens:${userId}`}, 0))`);
        return createApiToken(tx, userId, request, deps.now());
      });
      return c.json(created satisfies CreateApiTokenResponse, 201);
    })
    .post('/:id/revoke', async (c) => {
      const userId = c.get('user').id;
      limit(userId);
      const id = c.req.param('id');
      const found = /^[0-9a-f-]{36}$/i.test(id) && (await revokeApiToken(deps.db, userId, id, deps.now()));
      if (!found) throw new HttpError(404, 'not_found', 'No such key');
      return c.body(null, 204);
    });
}
