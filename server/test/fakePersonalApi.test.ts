import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiErrorResponseSchema, attemptsResponseSchema, todayResponseSchema, type AttemptsResponse } from '../../shared/personalApi';

// scripts/fake-personal-api.mjs：給桌面端在本機測試的假伺服器。回應的格式要跟正式的 API 一樣（同一份 zod schema），
// 分頁、ETag、同步後的變更也要照正式的規則，桌面端照著它寫才不會到了正式的伺服器才出錯。

const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const PORT = 43_300 + Math.floor(Math.random() * 600);
const BASE = `http://localhost:${PORT}`;
const TOKEN = (JSON.parse(readFileSync(path.join(ROOT, 'docs/api-examples/token-created.json'), 'utf8')) as { token: string }).token;
let child: ChildProcess;

beforeAll(async () => {
  child = spawn(process.execPath, [path.join(ROOT, 'scripts/fake-personal-api.mjs')], { env: { ...process.env, FAKE_API_PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 100; i += 1) {
    const up = await fetch(`${BASE}/health`).then(
      (res) => res.ok,
      () => false,
    );
    if (up) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('The fake personal API did not start');
});

afterAll(() => {
  child.kill();
});

const get = (pathname: string, headers: Record<string, string> = {}) => fetch(`${BASE}${pathname}`, { headers: { authorization: `Bearer ${TOKEN}`, ...headers } });

async function readAll(cursor = ''): Promise<{ items: AttemptsResponse['items']; cursor: string }> {
  const items: AttemptsResponse['items'] = [];
  for (;;) {
    const page = attemptsResponseSchema.parse(await (await get(`/api/v1/attempts?limit=20${cursor ? `&cursor=${cursor}` : ''}`)).json());
    items.push(...page.items);
    cursor = page.nextCursor;
    if (!page.hasMore) return { items, cursor };
  }
}

describe('the fake personal API for desktop testing', () => {
  it('answers today like the real API, with ETag and 304', async () => {
    const res = await get('/api/v1/today');
    expect(res.status).toBe(200);
    const body = todayResponseSchema.parse(await res.json());
    expect(body.reviews.items.length).toBeGreaterThan(0);
    const etag = res.headers.get('etag')!;
    expect((await get('/api/v1/today', { 'if-none-match': etag })).status).toBe(304);
    expect(todayResponseSchema.parse(await (await get('/api/v1/today?fake=sprint')).json()).sprint).not.toBeNull();
    expect(todayResponseSchema.parse(await (await get('/api/v1/today?tz=Asia/Taipei')).json()).timezone).toBe('Asia/Taipei');
  });

  it('pages through attempts, then shows only what changed after a sync', async () => {
    await fetch(`${BASE}/fake/reset`, { method: 'POST' });
    const first = await readAll();
    expect(new Set(first.items.map((a) => a.uid)).size).toBe(first.items.length);
    const etag = (await get('/api/v1/today')).headers.get('etag')!;

    await fetch(`${BASE}/fake/sync`, { method: 'POST' });
    const changed = await readAll(first.cursor);
    expect(changed.items.map((a) => a.deleted)).toEqual([false, true, false]);
    // 從頭再拿一次：每一筆還是只出現一次
    const again = await readAll();
    expect(new Set(again.items.map((a) => a.uid)).size).toBe(again.items.length);
    expect(again.items.length).toBe(first.items.length + 1);
    expect((await get('/api/v1/today', { 'if-none-match': etag })).status).toBe(200);
  });

  it('gives the same errors as the real API', async () => {
    const cases: [string, Record<string, string>, number, string][] = [
      ['/api/v1/today', { authorization: '' }, 401, 'unauthorized'],
      ['/api/v1/today', { authorization: 'Bearer lcc_wrong' }, 401, 'invalid_token'],
      ['/api/v1/today?fake=expired', {}, 401, 'token_expired'],
      ['/api/v1/today?fake=scope', {}, 403, 'insufficient_scope'],
      ['/api/v1/today?fake=rate-limited', {}, 429, 'rate_limited'],
      ['/api/v1/today?fake=unavailable', {}, 503, 'unavailable'],
      ['/api/v1/today?tz=Mars/Base', {}, 400, 'invalid_request'],
      ['/api/v1/attempts?cursor=abc', {}, 400, 'invalid_request'],
      ['/api/v1/stats?range=30d', {}, 501, 'not_implemented'],
    ];
    for (const [pathname, headers, status, code] of cases) {
      const res = await get(pathname, headers);
      expect(res.status, pathname).toBe(status);
      expect(apiErrorResponseSchema.parse(await res.json()).error.code, pathname).toBe(code);
    }
    expect((await get('/api/v1/today?fake=rate-limited')).headers.get('retry-after')).toBeTruthy();
  });
});
