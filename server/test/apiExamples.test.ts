import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  apiErrorResponseSchema,
  attemptsResponseSchema,
  todayResponseSchema,
  type AttemptItem,
  type AttemptsResponse,
  type CreateApiTokenResponse,
} from '../../shared/personalApi';
import { unavailable } from '../../edge/proxy';
import { attempt, change, demoChanges, sequentialUids } from './demoRecords';
import { startTestServer, TestClient, type TestServer } from './helpers';

// docs/api-examples/ 的 JSON 範例：用網頁的示範資料，經過真的伺服器和 API 產生，跟程式不會對不上。
// 改了 API 的回應，這個測試會失敗；看過差異沒問題就用 UPDATE_API_EXAMPLES=1 重新產生：
//   cd server && UPDATE_API_EXAMPLES=1 npx vitest run test/apiExamples.test.ts
// 桌面端可以直接拿這些檔案當假資料（scripts/fake-personal-api.mjs 也讀這些檔案）。

const EXAMPLES = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'docs', 'api-examples');
const UPDATE = process.env.UPDATE_API_EXAMPLES === '1';
/** 美東 9/16 晚上 7:30：示範資料裡今天的複習和卡片都做了 */
const NOW = new Date('2026-09-16T23:30:00.000Z');
const DAY = '2026-09-16';
/** 範例裡的金鑰：不是真的，桌面的假伺服器（scripts/fake-personal-api.mjs）認這一把 */
const EXAMPLE_TOKEN = 'lcc_fake_desktop_key_for_local_testing_only_0000';
const EXAMPLE_TOKEN_ID = '11111111-2222-4333-8444-555555555555';

type LiveAttempt = Extract<AttemptItem, { deleted: false }>;

let server: TestServer;
let client: TestClient;
let token: string;
const written: string[] = [];

beforeEach(async () => {
  server = await startTestServer();
  server.clock.now = NOW;
  client = new TestClient(server.app);
  await client.register('demo@example.com');
});

afterEach(async () => {
  await server.close();
});

function check(name: string, body: unknown) {
  const file = path.join(EXAMPLES, name);
  const text = `${JSON.stringify(body, null, 2)}\n`;
  if (UPDATE) {
    writeFileSync(file, text);
    written.push(name);
    return;
  }
  expect(readFileSync(file, 'utf8').replaceAll('\r\n', '\n'), `${name} is out of date; see the comment at the top of this test`).toBe(text);
}

async function createToken(scopes: string[] = ['today:read', 'attempts:read']): Promise<CreateApiTokenResponse> {
  const res = await client.request('POST', '/api/tokens', { name: 'Desktop To-Do', scopes, expiresInDays: 90 });
  expect(res.status).toBe(201);
  const created = (await res.json()) as CreateApiTokenResponse;
  token = created.token;
  return created;
}

function get(pathname: string, key = token): Promise<Response> {
  return Promise.resolve(server.app.request(`http://localhost:5173${pathname}`, { headers: { authorization: `Bearer ${key}` } }));
}

async function json(pathname: string): Promise<unknown> {
  const res = await get(pathname);
  expect(res.status).toBe(200);
  return res.json();
}

describe('docs/api-examples', () => {
  it('today, attempts and their changes, from the demo data', async () => {
    const uid = sequentialUids();
    await client.sync(0, demoChanges(DAY, uid));
    const created = await createToken();
    check('token-created.json', { token: EXAMPLE_TOKEN, info: { ...created.info, id: EXAMPLE_TOKEN_ID, prefix: EXAMPLE_TOKEN.slice(0, 8) } });

    check('today.json', todayResponseSchema.parse(await json('/api/v1/today')));
    check('today-taipei.json', todayResponseSchema.parse(await json('/api/v1/today?tz=Asia/Taipei')));

    const first = attemptsResponseSchema.parse(await json('/api/v1/attempts?limit=3'));
    check('attempts-first-page.json', first);
    check('attempts-next-page.json', attemptsResponseSchema.parse(await json(`/api/v1/attempts?limit=3&cursor=${first.nextCursor}`)));

    // 給假伺服器用的：全部的練習紀錄（從頭拿到底）
    const all: AttemptsResponse = attemptsResponseSchema.parse(await json('/api/v1/attempts?limit=500'));
    expect(all.hasMore).toBe(false);
    check('attempts-all.json', all);

    // 之後在別台裝置：改了一筆、刪了一筆、離線時做的一筆同步上來
    const live = all.items.filter((a): a is LiveAttempt => !a.deleted);
    const edited = live.find((a) => a.problemId === 875)!;
    const removed = live.find((a) => a.problemId === 153)!;
    const later = Date.parse('2026-09-17T01:10:00.000Z');
    await client.sync(0, [
      change('attempts', edited.uid, attempt(875, edited.day, { at: edited.at, rating: 'hint', hints: 2, minutes: 35, stuck: ['pattern'], editedAt: '2026-09-17T01:10:00.000Z' }), later),
      { collection: 'attempts', key: removed.uid, updatedAt: later, deleted: true },
      change('attempts', uid(), attempt(56, DAY, { at: '2026-09-16T22:40:00.000Z', minutes: 28 }), later),
    ]);
    server.clock.now = new Date('2026-09-17T01:15:00.000Z');
    check('attempts-changes.json', attemptsResponseSchema.parse(await json(`/api/v1/attempts?cursor=${all.nextCursor}`)));
  });

  it('a sprint', async () => {
    const changes = demoChanges(DAY, sequentialUids()).map((c) =>
      c.collection === 'settings'
        ? change('settings', 'app', { ...(c.data as object), sprint: { date: '2026-09-21', company: 'Google', weekdayMinutes: 90, weekendMinutes: 180, reviewDays: 2 } }, c.updatedAt)
        : c,
    );
    await client.sync(0, changes);
    await createToken();
    const body = todayResponseSchema.parse(await json('/api/v1/today'));
    expect(body.sprint).not.toBeNull();
    check('today-sprint.json', body);
  });

  it('every error a desktop client should handle', async () => {
    const full = await createToken(['today:read', 'attempts:read']);
    const todayOnly = await createToken(['today:read']);
    const errors: Record<string, unknown> = {};
    const record = async (label: string, res: Response, headers: string[] = []) => {
      errors[label] = {
        status: res.status,
        headers: Object.fromEntries(headers.map((h) => [h, res.headers.get(h)])),
        body: apiErrorResponseSchema.parse(await res.json()),
      };
    };
    await record('missing key', await server.app.request('http://localhost:5173/api/v1/today'), ['www-authenticate']);
    await record('wrong or revoked key', await get('/api/v1/today', 'lcc_wrong'), ['www-authenticate']);
    await record('scope not granted', await get('/api/v1/attempts', todayOnly.token), ['www-authenticate']);
    await record('bad time zone', await get('/api/v1/today?tz=Mars/Base', full.token));
    await record('bad cursor', await get('/api/v1/attempts?cursor=abc', full.token));
    const stats = await createToken(['stats:read']);
    await record('stats not available yet', await get('/api/v1/stats?range=30d', stats.token));
    server.clock.now = new Date(NOW.getTime() + 91 * 24 * 60 * 60 * 1000);
    await record('expired key', await get('/api/v1/today', stats.token), ['www-authenticate']);
    server.clock.now = NOW;
    const busy = await createToken(['today:read']);
    for (let i = 0; i < 60; i += 1) await get('/api/v1/today', busy.token);
    await record('too many requests', await get('/api/v1/today', busy.token), ['retry-after']);
    // Render 睡著或掛了時，Cloudflare 上的 Worker 自己回的（edge/proxy.ts），不是伺服器回的
    await record('server waking up or down (from the Cloudflare edge)', unavailable(), ['retry-after']);
    check('errors.json', errors);
  });

  it('were all written when updating', () => {
    if (UPDATE) expect(written.length).toBeGreaterThan(0);
  });
});
