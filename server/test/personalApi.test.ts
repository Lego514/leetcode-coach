import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  API_RATE_PER_MINUTE,
  attemptsResponseSchema,
  todayResponseSchema,
  type ApiTokenListResponse,
  type AttemptsResponse,
  type CreateApiTokenResponse,
  type TodayResponse,
} from '../../shared/personalApi';
import type { Collection } from '../../shared/constants';
import { buildDailyPlan } from '../../src/lib/dailyPlan';
import { attempt, change, demoChanges as demoRecords, sequentialUids } from './demoRecords';
import { createReset, consumeReset } from '../src/auth/reset';
import { apiTokens } from '../src/db/schema';
import { startTestServer, TestClient, type TestServer } from './helpers';

// 個人 API：金鑰的管理、驗證、帳號隔離，今天的計畫跟網頁一致，練習紀錄的分頁和修改刪除。
// 測試伺服器的時鐘是 2026-09-16T12:00Z：美東 9/16 早上 8 點。

let server: TestServer;
let ray: TestClient;

beforeEach(async () => {
  server = await startTestServer();
  ray = new TestClient(server.app);
  await ray.register('ray@example.com');
});

afterEach(async () => {
  await server.close();
});

const FULL_ACCESS = { name: 'Desktop To-Do', scopes: ['today:read', 'attempts:read'], expiresInDays: 90 };

async function createToken(client: TestClient, body: unknown = FULL_ACCESS): Promise<CreateApiTokenResponse> {
  const res = await client.request('POST', '/api/tokens', body);
  expect(res.status).toBe(201);
  return (await res.json()) as CreateApiTokenResponse;
}

/** 桌面的程式：只帶金鑰，不帶 cookie、不帶 Origin */
function callApi(token: string | null, path: string, headers: Record<string, string> = {}): Promise<Response> {
  return Promise.resolve(
    server.app.request(`http://localhost:5173${path}`, {
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    }),
  );
}

async function today(token: string, query = ''): Promise<TodayResponse> {
  const res = await callApi(token, `/api/v1/today${query}`);
  expect(res.status).toBe(200);
  return todayResponseSchema.parse(await res.json());
}

async function attemptsPage(token: string, query = ''): Promise<AttemptsResponse> {
  const res = await callApi(token, `/api/v1/attempts${query}`);
  expect(res.status).toBe(200);
  return attemptsResponseSchema.parse(await res.json());
}

const uid = sequentialUids();
const demoChanges = (day: string) => demoRecords(day, uid);

describe('managing keys in the app', () => {
  it('shows a new key once, then only its prefix', async () => {
    const created = await createToken(ray);
    expect(created.token).toMatch(/^lcc_[A-Za-z0-9_-]{43}$/);
    expect(created.info).toMatchObject({ name: 'Desktop To-Do', scopes: ['today:read', 'attempts:read'], lastUsedAt: null });
    expect(created.info.prefix).toBe(created.token.slice(0, 8));
    expect(new Date(created.info.expiresAt).getTime() - server.clock.now.getTime()).toBe(90 * 24 * 60 * 60 * 1000);

    const list = (await (await ray.request('GET', '/api/tokens')).json()) as ApiTokenListResponse;
    expect(list.tokens).toEqual([created.info]);
    expect(JSON.stringify(list)).not.toContain(created.token);
    // 資料庫只存雜湊
    const rows = await server.database.db.select({ tokenHash: apiTokens.tokenHash }).from(apiTokens);
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0].tokenHash).not.toContain(created.token.slice(4));
  });

  it('needs a signed-in session, and a key cannot manage keys', async () => {
    const { token } = await createToken(ray);
    const anonymous = new TestClient(server.app);
    expect((await anonymous.request('GET', '/api/tokens')).status).toBe(401);
    expect((await anonymous.request('POST', '/api/tokens', FULL_ACCESS)).status).toBe(401);
    const withKey = await server.app.request('http://localhost:5173/api/tokens', { headers: { authorization: `Bearer ${token}` } });
    expect(withKey.status).toBe(401);
  });

  it('rejects unknown scopes, empty scopes and other expiry lengths', async () => {
    for (const body of [
      { ...FULL_ACCESS, scopes: [] },
      { ...FULL_ACCESS, scopes: ['notes:read'] },
      { ...FULL_ACCESS, scopes: ['today:read', 'today:read'] },
      { ...FULL_ACCESS, expiresInDays: 1000 },
      { ...FULL_ACCESS, name: '  ' },
    ]) {
      const res = await ray.request('POST', '/api/tokens', body);
      expect(res.status).toBe(400);
    }
  });

  it('allows five keys at a time', async () => {
    for (let i = 0; i < 5; i += 1) await createToken(ray, { ...FULL_ACCESS, name: `key ${i}` });
    const sixth = await ray.request('POST', '/api/tokens', FULL_ACCESS);
    expect(sixth.status).toBe(409);
    expect(((await sixth.json()) as { error: { code: string } }).error.code).toBe('too_many_tokens');
  });

  it('revokes a key right away, and only its owner can', async () => {
    const created = await createToken(ray);
    const mallory = new TestClient(server.app);
    await mallory.register('mallory@example.com');
    expect((await mallory.request('POST', `/api/tokens/${created.info.id}/revoke`)).status).toBe(404);
    expect((await callApi(created.token, '/api/v1/today')).status).toBe(200);

    expect((await ray.request('POST', `/api/tokens/${created.info.id}/revoke`)).status).toBe(204);
    const after = await callApi(created.token, '/api/v1/today');
    expect(after.status).toBe(401);
    expect(((await after.json()) as { error: { code: string } }).error.code).toBe('invalid_token');
    expect(((await (await ray.request('GET', '/api/tokens')).json()) as ApiTokenListResponse).tokens).toEqual([]);
    expect((await ray.request('POST', '/api/tokens/not-a-uuid/revoke')).status).toBe(404);
  });

  it('revokes every key when the password is reset', async () => {
    const { token } = await createToken(ray);
    const me = await ray.whoami();
    const reset = await createReset(server.database.db, me!.id, server.clock.now);
    expect(await consumeReset(server.database.db, reset.token, 'a brand new password', server.clock.now)).toBe(me!.id);
    expect((await callApi(token, '/api/v1/today')).status).toBe(401);
  });
});

describe('reading with a key', () => {
  it('needs a key in the Authorization header; a session cookie alone is not enough', async () => {
    const missing = await callApi(null, '/api/v1/today');
    expect(missing.status).toBe(401);
    expect(missing.headers.get('www-authenticate')).toContain('Bearer');
    expect(await missing.json()).toEqual({ error: { code: 'unauthorized', message: expect.any(String) } });
    expect((await ray.request('GET', '/api/v1/today')).status).toBe(401);

    const wrong = await callApi('lcc_wrongwrongwrong', '/api/v1/today');
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get('www-authenticate')).toContain('error="invalid_token"');
  });

  it('stops working after it expires', async () => {
    const { token } = await createToken(ray, { ...FULL_ACCESS, expiresInDays: 30 });
    server.clock.now = new Date(server.clock.now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const res = await callApi(token, '/api/v1/today');
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('token_expired');
    // 30 天後登入也過期了，重新登入再看：過期的金鑰不在列表裡
    await ray.login('ray@example.com');
    expect(((await (await ray.request('GET', '/api/tokens')).json()) as ApiTokenListResponse).tokens).toEqual([]);
  });

  it('only reads what its scopes allow', async () => {
    const { token } = await createToken(ray, { ...FULL_ACCESS, scopes: ['today:read'] });
    expect((await callApi(token, '/api/v1/today')).status).toBe(200);
    const attempts = await callApi(token, '/api/v1/attempts');
    expect(attempts.status).toBe(403);
    expect(attempts.headers.get('www-authenticate')).toContain('scope="attempts:read"');
    expect(((await attempts.json()) as { error: { code: string } }).error.code).toBe('insufficient_scope');
  });

  it('keeps the stats URL for later: 501 with stats:read, 403 without', async () => {
    const withStats = await createToken(ray, { ...FULL_ACCESS, scopes: ['stats:read'] });
    const res = await callApi(withStats.token, '/api/v1/stats?range=30d');
    expect(res.status).toBe(501);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('not_implemented');
    const without = await createToken(ray);
    expect((await callApi(without.token, '/api/v1/stats')).status).toBe(403);
  });

  it(`allows ${API_RATE_PER_MINUTE} requests a minute per key`, async () => {
    const { token } = await createToken(ray);
    for (let i = 0; i < API_RATE_PER_MINUTE; i += 1) expect((await callApi(token, '/api/v1/attempts?limit=1')).status).toBe(200);
    const over = await callApi(token, '/api/v1/attempts?limit=1');
    expect(over.status).toBe(429);
    expect(Number(over.headers.get('retry-after'))).toBeGreaterThan(0);
    server.clock.now = new Date(server.clock.now.getTime() + 61_000);
    expect((await callApi(token, '/api/v1/attempts?limit=1')).status).toBe(200);
  });

  it('blocks an address that keeps sending wrong keys', async () => {
    for (let i = 0; i < 20; i += 1) expect((await callApi(`lcc_guess${i}`, '/api/v1/today')).status).toBe(401);
    expect((await callApi('lcc_guess', '/api/v1/today')).status).toBe(429);
  });

  it('only ever sees the data of the account that made the key', async () => {
    const mallory = new TestClient(server.app);
    await mallory.register('mallory@example.com');
    await ray.sync(0, [change('attempts', uid(), attempt(217, '2026-09-16'))]);
    await mallory.sync(0, [change('attempts', uid(), attempt(704, '2026-09-16', { rating: 'hint', hints: 1 }))]);
    const rayKey = await createToken(ray);
    const malloryKey = await createToken(mallory);

    const rays = await attemptsPage(rayKey.token);
    expect(rays.items.map((a) => (a.deleted ? null : a.problemId))).toEqual([217]);
    const mallorys = await attemptsPage(malloryKey.token);
    expect(mallorys.items.map((a) => (a.deleted ? null : a.problemId))).toEqual([704]);
    expect((await today(rayKey.token)).activity.coding).toMatchObject({ problems: 1, solo: 1, hint: 0 });
    expect((await today(malloryKey.token)).activity.coding).toMatchObject({ problems: 1, solo: 0, hint: 1 });
  });
});

describe('GET /api/v1/today', () => {
  it('gives the same reviews and new problems as the app’s Today page, from the same records', async () => {
    const day = '2026-09-16';
    const changes = demoChanges(day);
    await ray.sync(0, changes);
    const { token } = await createToken(ray);
    const body = await today(token);

    // 網頁的今天頁用同一個函式（src/store/dailyPlan.ts → buildDailyPlan），餵它網頁收到同步後的紀錄
    const records = (collection: Collection) => changes.filter((c) => c.collection === collection).map((c) => ({ ...(c.data as object), uid: c.key }));
    const plan = buildDailyPlan({
      today: day,
      settings: { ...(changes.find((c) => c.collection === 'settings')!.data as object), key: 'app' } as never,
      customProblems: [],
      attempts: records('attempts') as never,
      mocks: records('mocks') as never,
    });
    expect(body.reviews.items.map((p) => p.id)).toEqual(plan.reviews.today.map((p) => p.id));
    expect(body.reviews.items.length).toBeGreaterThan(0);
    expect(body.newProblems.items.map((p) => p.id)).toEqual(plan.newProblems.picks.map((pick) => pick.problem.id));
    expect(body.newProblems.items.length).toBe(3);
    expect(body.reviews.dueTotal).toBe(plan.reviews.due.length);
    expect(body.reviews.doneToday).toBe(1);
    expect(body.streak.days).toBeGreaterThan(5);
    expect(body).toMatchObject({ apiVersion: 1, timezone: 'America/New_York', date: day, dayEndsAt: '2026-09-17T04:00:00.000Z' });
    // 新題預設不寫題型（面試時沒人告訴你），複習的題寫
    expect(body.newProblems.items.every((p) => p.pattern === undefined)).toBe(true);
    expect(body.reviews.items.every((p) => p.pattern !== undefined)).toBe(true);
    expect(body.reviews.items[0].url).toMatch(/^https:\/\/leetcode\.com\/problems\/[a-z0-9-]+\/$/);
  });

  it('never returns notes, transcripts or the one-line note about where you got stuck', async () => {
    await ray.sync(0, [
      ...demoChanges('2026-09-16'),
      change('notes', '1', { idea: 'SECRET-IDEA', explanation: '', time: '', space: '', pitfalls: '', code: 'SECRET-CODE', language: 'python', updatedAt: '2026-09-16T12:00:00.000Z' }),
    ]);
    const { token } = await createToken(ray);
    const texts = [JSON.stringify(await today(token)), JSON.stringify(await attemptsPage(token, '?limit=500'))].join('\n');
    expect(texts).not.toContain('SECRET');
    // 示範資料裡卡在哪的那句話
    expect(texts).not.toContain('eating speed');
    expect(texts).not.toContain('stuckNote');
    expect(texts).not.toContain('transcript');
    expect(texts).not.toContain('reflection');
  });

  it('uses the time zone it is given, New York by default, and changes the day at local midnight', async () => {
    await ray.sync(0, [change('attempts', uid(), attempt(217, '2026-09-16'))]);
    const { token } = await createToken(ray);
    // UTC 9/17 03:30：美東還是 9/16 晚上，台北已經是 9/17
    server.clock.now = new Date('2026-09-17T03:30:00Z');
    const ny = await today(token);
    expect(ny).toMatchObject({ timezone: 'America/New_York', date: '2026-09-16', dayEndsAt: '2026-09-17T04:00:00.000Z' });
    expect(ny.activity.practiced).toBe(true);
    const taipei = await today(token, '?tz=Asia/Taipei');
    expect(taipei).toMatchObject({ timezone: 'Asia/Taipei', date: '2026-09-17', dayEndsAt: '2026-09-17T16:00:00.000Z' });
    expect(taipei.activity.practiced).toBe(false);
    // 過了美東午夜：換成新的一天
    server.clock.now = new Date('2026-09-17T04:00:00Z');
    expect((await today(token)).date).toBe('2026-09-17');

    const bad = await callApi(token, '/api/v1/today?tz=Not/AZone');
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe('invalid_request');
  });

  it('says when the day ends on the days daylight saving time starts and ends', async () => {
    const { token } = await createToken(ray);
    server.clock.now = new Date('2026-03-08T15:00:00Z');
    expect(await today(token)).toMatchObject({ date: '2026-03-08', dayEndsAt: '2026-03-09T04:00:00.000Z' });
    server.clock.now = new Date('2026-11-01T15:00:00Z');
    expect(await today(token)).toMatchObject({ date: '2026-11-01', dayEndsAt: '2026-11-02T05:00:00.000Z' });
    // 退回的那一小時（凌晨 1 點出現兩次）還是 11/1
    server.clock.now = new Date('2026-11-01T06:30:00Z');
    expect(await today(token)).toMatchObject({ date: '2026-11-01', dayEndsAt: '2026-11-02T05:00:00.000Z' });
  });

  it('tells coding, hints, solutions, recall, flashcards and speaking apart, and does not count marking old problems', async () => {
    const day = '2026-09-16';
    const { token } = await createToken(ray);
    await ray.sync(0, [change('attempts', uid(), attempt(1, day, { mode: 'import' })), change('attempts', uid(), attempt(2, day, { mode: 'import', rating: 'hint' }))]);
    const onlyImported = await today(token);
    expect(onlyImported.activity).toMatchObject({ practiced: false, portions: 0, codingPracticed: false, imported: 2 });

    await ray.sync(0, [
      change('attempts', uid(), attempt(217, day)),
      change('attempts', uid(), attempt(242, day, { rating: 'hint', hints: 2 })),
      change('attempts', uid(), attempt(242, day, { rating: 'solo', at: `${day}T18:00:00.000Z` })),
      change('attempts', uid(), attempt(49, day, { rating: 'solution', sawSolution: true })),
      change('attempts', uid(), attempt(347, day, { rating: 'fail' })),
      change('attempts', uid(), attempt(238, day, { mode: 'review', recalled: true })),
      ...Array.from({ length: 6 }, () => change('cardReviews', uid(), { cardId: 'pattern:217', day, at: `${day}T07:00:00.000Z`, result: 'good' })),
      change('mocks', uid(), { problemId: 1, kind: 'explain', day, startedAt: `${day}T20:00:00.000Z`, limitSec: 120, usedSec: 100, steps: ['insight'], reflection: '' }),
      change('mocks', uid(), { problemId: 1, kind: 'full', day, startedAt: `${day}T21:00:00.000Z`, limitSec: 2700, usedSec: 2000, steps: [], rating: 'solo', reflection: '' }),
      change('rehearsals', uid(), { questionId: 'conflict-disagree', day, startedAt: `${day}T22:00:00.000Z`, limitSec: 120, usedSec: 90, covered: ['situation'] }),
    ]);
    const body = await today(token);
    expect(body.activity).toEqual({
      practiced: true,
      // 不同的題 5 題（217、242、49、347、238）+ 卡片一回合 + 行為面試一次
      portions: 7,
      codingPracticed: true,
      coding: { problems: 4, attempts: 5, solo: 2, hint: 1, solution: 1, notYet: 1 },
      recalled: 1,
      cards: { reviews: 6, rounds: 1 },
      speaking: { explanations: 1, mockInterviews: 1, behavioral: 1 },
      imported: 2,
    });
  });

  it('follows a sprint: the interview date, today’s minutes and problems pulled forward', async () => {
    const day = '2026-09-16';
    const changes = demoChanges(day).map((c) =>
      c.collection === 'settings'
        ? change('settings', 'app', { ...(c.data as object), sprint: { date: '2026-09-20', weekdayMinutes: 90, weekendMinutes: 180, reviewDays: 2 } })
        : c,
    );
    await ray.sync(0, changes);
    const { token } = await createToken(ray);
    const body = await today(token);
    expect(body.sprint).toEqual({ interviewDate: '2026-09-20', daysLeft: 4, phase: 'learn', minutesToday: 90 });
    const records = (collection: Collection) => changes.filter((c) => c.collection === collection).map((c) => ({ ...(c.data as object), uid: c.key }));
    const plan = buildDailyPlan({
      today: day,
      settings: { ...(changes.find((c) => c.collection === 'settings')!.data as object), key: 'app' } as never,
      customProblems: [],
      attempts: records('attempts') as never,
      mocks: records('mocks') as never,
    });
    expect(body.newProblems.items.map((p) => p.id)).toEqual(plan.newProblems.picks.map((pick) => pick.problem.id));
    expect(body.newProblems.dailyGoal).toBe(plan.sprintDay!.newProblems.length);
    expect(body.reviews.items.filter((p) => p.status === 'sprintEarly').map((p) => p.id)).toEqual(plan.reviews.pulled.map((p) => p.id));

    // 最後兩天只複習
    server.clock.now = new Date('2026-09-18T15:00:00Z');
    expect((await today(token)).sprint).toMatchObject({ daysLeft: 2, phase: 'review' });
    // 面試當天沒有今天的衝刺計畫
    server.clock.now = new Date('2026-09-20T15:00:00Z');
    expect((await today(token)).sprint).toEqual({ interviewDate: '2026-09-20', daysLeft: 0, phase: null, minutesToday: null });
  });

  it('includes problems you added yourself', async () => {
    await ray.sync(0, [
      change('customProblems', '3001', { slug: 'my-own-problem', title: 'My Own Problem', difficulty: 'Medium', pattern: 'graphs', premium: false }),
      change('attempts', uid(), attempt(3001, '2026-09-10', { rating: 'hint', hints: 2 })),
    ]);
    const { token } = await createToken(ray);
    const body = await today(token);
    const mine = body.reviews.items.find((p) => p.id === 3001);
    expect(mine).toMatchObject({ title: 'My Own Problem', custom: true, url: 'https://leetcode.com/problems/my-own-problem/', status: 'overdue', rewrite: true });
    expect((await attemptsPage(token)).items[0]).toMatchObject({ problemId: 3001, title: 'My Own Problem' });
  });

  it('changes dataVersion and the ETag when new data syncs, and answers 304 when nothing changed', async () => {
    const { token } = await createToken(ray);
    const first = await callApi(token, '/api/v1/today');
    const etag = first.headers.get('etag')!;
    const before = todayResponseSchema.parse(await first.json());
    expect(etag).toMatch(/^"[A-Za-z0-9_-]+"$/);
    expect(before.dataVersion).toBe('0');

    // 時間變了、內容沒變：同一個 ETag
    server.clock.now = new Date(server.clock.now.getTime() + 5 * 60_000);
    const same = await callApi(token, '/api/v1/today', { 'if-none-match': etag });
    expect(same.status).toBe(304);
    expect(same.headers.get('etag')).toBe(etag);

    await ray.sync(0, [change('attempts', uid(), attempt(217, '2026-09-16'))]);
    const changed = await callApi(token, '/api/v1/today', { 'if-none-match': etag });
    expect(changed.status).toBe(200);
    expect(changed.headers.get('etag')).not.toBe(etag);
    expect(Number(todayResponseSchema.parse(await changed.json()).dataVersion)).toBeGreaterThan(0);
  });
});

describe('GET /api/v1/attempts', () => {
  it('pages through every attempt with cursor, limit, nextCursor and hasMore', async () => {
    const uids = Array.from({ length: 5 }, () => uid());
    await ray.sync(0, uids.map((key, i) => change('attempts', key, attempt(217 + i, `2026-09-1${i}`))));
    const { token } = await createToken(ray);

    const seen: string[] = [];
    let cursor = '';
    let pages = 0;
    for (;;) {
      const page = await attemptsPage(token, `?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      seen.push(...page.items.map((a) => a.uid));
      pages += 1;
      cursor = page.nextCursor;
      if (!page.hasMore) break;
    }
    expect(pages).toBe(3);
    expect(seen).toEqual(uids);
    // 沒有新的變更：同一個游標、空的一頁
    const empty = await attemptsPage(token, `?cursor=${cursor}`);
    expect(empty).toMatchObject({ items: [], nextCursor: cursor, hasMore: false });

    for (const query of ['?limit=0', '?limit=501', '?limit=abc', '?cursor=-1', '?cursor=abc']) {
      expect((await callApi(token, `/api/v1/attempts${query}`)).status).toBe(400);
    }
  });

  it('returns edits and deletions after the cursor, so a desktop copy stays in step', async () => {
    const kept = uid();
    const edited = uid();
    const removed = uid();
    await ray.sync(0, [
      change('attempts', kept, attempt(217, '2026-09-14')),
      change('attempts', edited, attempt(242, '2026-09-15', { rating: 'hint', hints: 1 })),
      change('attempts', removed, attempt(1, '2026-09-15')),
    ]);
    const { token } = await createToken(ray);
    const first = await attemptsPage(token);
    expect(first.items).toHaveLength(3);
    const beforeVersion = Number(first.dataVersion);

    // 另一台裝置：改了一筆的結果和卡在哪、刪了一筆
    await ray.sync(0, [
      change('attempts', edited, attempt(242, '2026-09-15', { rating: 'solo', stuck: ['edge'], editedAt: '2026-09-16T11:00:00.000Z' }), 2000),
      { collection: 'attempts', key: removed, updatedAt: 2000, deleted: true },
    ]);
    const next = await attemptsPage(token, `?cursor=${first.nextCursor}`);
    expect(next.items).toEqual([
      expect.objectContaining({ uid: edited, deleted: false, rating: 'solo', stuck: ['logic'], editedAt: '2026-09-16T11:00:00.000Z', changedAt: new Date(2000).toISOString() }),
      { uid: removed, deleted: true, changedAt: new Date(2000).toISOString() },
    ]);
    expect(Number(next.dataVersion)).toBeGreaterThan(beforeVersion);
    // 從頭拿：每一筆只出現一次，是最新的樣子
    const fresh = await attemptsPage(token);
    expect(fresh.items.map((a) => [a.uid, a.deleted])).toEqual([
      [kept, false],
      [edited, false],
      [removed, true],
    ]);
  });

  it('picks up practice recorded offline and synced later, with its original day', async () => {
    await ray.sync(0, [change('attempts', uid(), attempt(217, '2026-09-16'))]);
    const { token } = await createToken(ray);
    const first = await attemptsPage(token);
    const before = await today(token);
    expect(before.activity.coding.problems).toBe(1);

    // 手機昨天和今天早上離線時做的，現在才同步上來
    const offlineYesterday = uid();
    const offlineToday = uid();
    await ray.sync(0, [
      change('attempts', offlineYesterday, attempt(242, '2026-09-15', { at: '2026-09-15T23:00:00.000Z' }), 500),
      change('attempts', offlineToday, attempt(1, '2026-09-16', { at: '2026-09-16T10:00:00.000Z' }), 600),
    ]);
    const next = await attemptsPage(token, `?cursor=${first.nextCursor}`);
    expect(next.items.map((a) => a.uid)).toEqual([offlineYesterday, offlineToday]);
    expect(next.items[0]).toMatchObject({ day: '2026-09-15', countsAsPractice: true, coding: true });
    const after = await today(token);
    expect(after.activity.coding.problems).toBe(2);
    expect(Number(after.dataVersion)).toBeGreaterThan(Number(before.dataVersion));
  });

  it('marks what counts as practice and maps old stuck codes', async () => {
    await ray.sync(0, [
      change('attempts', uid(), attempt(1, '2026-09-10', { mode: 'import', delayDays: 3 })),
      change('attempts', uid(), attempt(2, '2026-09-11', { mode: 'review', recalled: true, stuck: ['bug', 'time'], stuckNote: 'private' })),
    ]);
    const { token } = await createToken(ray);
    const page = await attemptsPage(token);
    expect(page.items[0]).toMatchObject({ mode: 'import', countsAsPractice: false, coding: false, hints: 0, sawSolution: false, minutes: 20 });
    expect(page.items[1]).toMatchObject({ mode: 'review', countsAsPractice: true, coding: false, recalled: true, stuck: ['logic', 'time'] });
    expect(page.items[1]).not.toHaveProperty('stuckNote');
    expect(page.items[0]).not.toHaveProperty('delayDays');
  });
});
