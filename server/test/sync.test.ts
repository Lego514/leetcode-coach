import { randomBytes, randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SYNC_BATCH_SIZE } from '../../shared/constants';
import type { SyncChange } from '../../shared/protocol';
import { latestPerRecord } from '../src/sync/service';
import { note, startTestServer, TestClient, type TestServer } from './helpers';

let server: TestServer;
let client: TestClient;

beforeEach(async () => {
  server = await startTestServer();
  client = new TestClient(server.app);
  await client.register('ray@example.com');
});

afterEach(async () => {
  await server.close();
});

const noteChange = (key: string, idea: string, updatedAt: number): SyncChange => ({
  collection: 'notes',
  key,
  updatedAt,
  deleted: false,
  data: note(idea),
});

describe('POST /api/sync', () => {
  it('stores pushed changes and returns them to another device', async () => {
    const first = await client.sync(0, [noteChange('1', 'hash map', 100)]);
    expect(first.rejected).toEqual([]);
    expect(first.changes).toEqual([noteChange('1', 'hash map', 100)]);
    expect(first.cursor).toBeGreaterThan(0);
    expect(first.hasMore).toBe(false);

    const laptop = new TestClient(server.app);
    await laptop.login('ray@example.com');
    const pulled = await laptop.sync(0, []);
    expect(pulled.changes).toEqual([noteChange('1', 'hash map', 100)]);

    // 游標之後沒有新東西
    const again = await laptop.sync(pulled.cursor, []);
    expect(again.changes).toEqual([]);
    expect(again.cursor).toBe(pulled.cursor);
  });

  it('keeps the newest write and reports stale pushes', async () => {
    await client.sync(0, [noteChange('1', 'newer', 200)]);
    const stale = await client.sync(0, [noteChange('1', 'older', 100)]);
    expect(stale.rejected).toEqual([noteChange('1', 'newer', 200)]);

    const { changes } = await client.sync(0, []);
    expect(changes).toEqual([noteChange('1', 'newer', 200)]);

    // 時間相同時保留伺服器上的版本，並回傳給用戶端
    const same = await client.sync(0, [noteChange('1', 'same time', 200)]);
    expect(same.rejected).toEqual([noteChange('1', 'newer', 200)]);
  });

  it('propagates deletions as tombstones', async () => {
    const id = randomUUID();
    const attempt = {
      collection: 'attempts' as const,
      key: id,
      updatedAt: 100,
      deleted: false,
      data: { problemId: 1, day: '2026-09-16', at: '2026-09-16T10:00:00.000Z', rating: 'solo', mode: 'practice' },
    };
    const { cursor } = await client.sync(0, [attempt]);
    const deleted = await client.sync(cursor, [{ collection: 'attempts', key: id, updatedAt: 150, deleted: true }]);
    expect(deleted.changes).toEqual([{ collection: 'attempts', key: id, updatedAt: 150, deleted: true }]);

    // 刪除後，比較舊的修改不能把資料救回來
    const resurrect = await client.sync(deleted.cursor, [{ ...attempt, updatedAt: 120 }]);
    expect(resurrect.rejected).toEqual([{ collection: 'attempts', key: id, updatedAt: 150, deleted: true }]);
  });

  it('collapses duplicate keys in one batch to the latest change', async () => {
    const res = await client.sync(0, [noteChange('1', 'a', 100), noteChange('1', 'b', 300), noteChange('1', 'c', 200)]);
    expect(res.changes).toEqual([noteChange('1', 'b', 300)]);
    expect(latestPerRecord([noteChange('2', 'x', 5), noteChange('2', 'y', 5)])[0].data).toMatchObject({ idea: 'y' });
  });

  it('pages through large histories', async () => {
    const many: SyncChange[] = Array.from({ length: SYNC_BATCH_SIZE + 5 }, (_, i) => noteChange(String(i + 1), `n${i}`, 100));
    await client.sync(0, many.slice(0, SYNC_BATCH_SIZE));
    await client.sync(0, many.slice(SYNC_BATCH_SIZE));

    const page1 = await client.sync(0, []);
    expect(page1.changes).toHaveLength(SYNC_BATCH_SIZE);
    expect(page1.hasMore).toBe(true);
    const page2 = await client.sync(page1.cursor, []);
    expect(page2.changes).toHaveLength(5);
    expect(page2.hasMore).toBe(false);
  });

  it('keeps each user’s data separate', async () => {
    await client.sync(0, [noteChange('1', 'mine', 100)]);
    const other = new TestClient(server.app);
    await other.register('other@example.com');
    expect((await other.sync(0, [])).changes).toEqual([]);
    await other.sync(0, [noteChange('1', 'theirs', 500)]);
    expect((await client.sync(0, [])).changes).toEqual([noteChange('1', 'mine', 100)]);
  });

  it('validates keys and data per collection', async () => {
    const cases: unknown[] = [
      { collection: 'attempts', key: 'not-a-uuid', updatedAt: 1, deleted: true },
      { collection: 'notes', key: '1', updatedAt: 1, deleted: false, data: { idea: 42 } },
      { collection: 'notes', key: '1', updatedAt: 1, deleted: true, data: note('x') },
      { collection: 'settings', key: 'other', updatedAt: 1, deleted: false, data: { activeList: 'blind75', dailyNew: 1, language: 'go' } },
      { collection: 'progress', key: '1', updatedAt: 1, deleted: true },
      { collection: 'notes', key: '1', updatedAt: -1, deleted: true },
      { collection: 'cardReviews', key: randomUUID(), updatedAt: 1, deleted: false, data: { cardId: 'Bad Id', day: '2026-10-05', at: '2026-10-05T12:00:00.000Z', result: 'good' } },
      { collection: 'cardReviews', key: randomUUID(), updatedAt: 1, deleted: false, data: { cardId: 'tip:heap-min', day: '2026-10-05', at: '2026-10-05T12:00:00.000Z', result: 'perfect' } },
    ];
    for (const change of cases) {
      const res = await client.request('POST', '/api/sync', { cursor: 0, changes: [change] });
      expect(res.status, JSON.stringify(change)).toBe(400);
    }
    const tooMany = await client.request('POST', '/api/sync', {
      cursor: 0,
      changes: Array.from({ length: SYNC_BATCH_SIZE + 1 }, (_, i) => noteChange(String(i + 1), 'x', 1)),
    });
    expect(tooMany.status).toBe(400);
  });

  it('stores flashcard answers', async () => {
    const key = randomUUID();
    const data = { cardId: 'signal:arrays:0', day: '2026-10-05', at: '2026-10-05T12:00:00.000Z', result: 'fuzzy' };
    const res = await client.sync(0, [{ collection: 'cardReviews', key, updatedAt: 1, deleted: false, data }]);
    expect(res.rejected).toEqual([]);
    expect(res.changes).toEqual([{ collection: 'cardReviews', key, updatedAt: 1, deleted: false, data }]);
  });

  it('stores whiteboards and rejects bad keys or elements', async () => {
    const data = {
      doc: { elements: [{ type: 'list', id: 'a1', x: 0, y: 0, variant: 'array', label: 'nums', items: ['1', '2'] }] },
      updatedAt: '2026-10-06T12:00:00.000Z',
    };
    const ok = await client.sync(0, [{ collection: 'boards', key: 'p1', updatedAt: 1, deleted: false, data }]);
    expect(ok.changes).toEqual([{ collection: 'boards', key: 'p1', updatedAt: 1, deleted: false, data }]);

    const bad: unknown[] = [
      { collection: 'boards', key: 'board-1', updatedAt: 1, deleted: false, data },
      { collection: 'boards', key: 'scratch', updatedAt: 1, deleted: false, data: { ...data, doc: { elements: [{ type: 'laser', id: 'x' }] } } },
    ];
    for (const change of bad) {
      const res = await client.request('POST', '/api/sync', { cursor: 0, changes: [change] });
      expect(res.status, JSON.stringify(change)).toBe(400);
    }
  });

  // dsa-whiteboard 0.1.23 起箭頭可以接到某一格、彎曲、畫虛線，框也能是虛線；
  // 同步的 schema 用套件的格式，舊版會把這些欄位丟掉，換到別台裝置就變回直線、接到整個元件
  it('keeps arrows attached to a cell, bent and dashed, and dashed frames', async () => {
    const data = {
      doc: {
        elements: [
          { type: 'list', id: 'a1', x: 0, y: 0, variant: 'array', label: 'nums', items: ['1', '2', '3'] },
          { type: 'shape', id: 's1', x: 0, y: 80, variant: 'rect', w: 120, h: 60, color: 'blue', dash: true },
          { type: 'arrow', id: 'r1', from: { id: 'a1', cell: 0 }, to: { id: 'a1', cell: 2 }, color: 'red', dash: true, bend: -90 },
        ],
      },
      updatedAt: '2026-11-22T12:00:00.000Z',
    };
    await client.sync(0, [{ collection: 'boards', key: 'p1', updatedAt: 1, deleted: false, data }]);

    const other = new TestClient(server.app);
    await other.login('ray@example.com');
    const res = await other.sync(0, []);
    expect(res.changes).toEqual([{ collection: 'boards', key: 'p1', updatedAt: 1, deleted: false, data }]);
  });

  it('stores behavioral stories and rejects unknown themes', async () => {
    const data = {
      title: 'Pipeline fix',
      situation: 'Nightly jobs failed.',
      task: 'I owned the fix.',
      action: 'I added retries and alerts.',
      result: 'Failures dropped to zero.',
      themes: ['failure', 'deadline'],
      updatedAt: '2026-10-10T12:00:00.000Z',
    };
    const key = '0b1f6f6e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';
    const ok = await client.sync(0, [{ collection: 'stories', key, updatedAt: 1, deleted: false, data }]);
    expect(ok.changes).toEqual([{ collection: 'stories', key, updatedAt: 1, deleted: false, data }]);
    const res = await client.request('POST', '/api/sync', {
      cursor: 0,
      changes: [{ collection: 'stories', key, updatedAt: 2, deleted: false, data: { ...data, themes: ['bragging'] } }],
    });
    expect(res.status).toBe(400);
  });

  it('stores solving-step notes and rejects unknown steps', async () => {
    const data = { ...note('hash map'), steps: { clarify: 'Find two indices that add up to target', edge: 'Duplicates, negatives', keep: 'Map value to index' } };
    const ok = await client.sync(0, [{ collection: 'notes', key: '1', updatedAt: 1, deleted: false, data }]);
    expect(ok.changes).toEqual([{ collection: 'notes', key: '1', updatedAt: 1, deleted: false, data }]);

    // 舊版本的筆記沒有 steps 也要收
    expect((await client.sync(0, [noteChange('2', 'two pointers', 1)])).rejected).toEqual([]);

    const bad = { collection: 'notes', key: '3', updatedAt: 1, deleted: false, data: { ...note('x'), steps: { vibes: 'nope' } } };
    expect((await client.request('POST', '/api/sync', { cursor: 0, changes: [bad] })).status).toBe(400);
  });

  it('drops unknown fields from stored data', async () => {
    const res = await client.sync(0, [{ collection: 'meta', key: '7', updatedAt: 1, deleted: false, data: { companies: ['Google'], secret: 'x' } }]);
    expect(res.changes[0].data).toEqual({ companies: ['Google'] });
  });
});

describe('sync limits per account', () => {
  let limited: TestServer;
  let user: TestClient;

  const start = async (limits: { maxRecords?: number; maxBytes?: number; perMinute?: number }) => {
    limited = await startTestServer({ syncLimits: { maxRecords: 1000, maxBytes: 10_000_000, perMinute: 1000, ...limits } });
    user = new TestClient(limited.app);
    await user.register('limits@example.com');
  };
  const push = (changes: SyncChange[]) => user.request('POST', '/api/sync', { cursor: 0, changes });

  afterEach(async () => {
    await limited.close();
  });

  it('refuses new records past the record cap and keeps the upload out, but still syncs edits', async () => {
    await start({ maxRecords: 3 });
    expect((await push([noteChange('1', 'a', 1), noteChange('2', 'b', 1), noteChange('3', 'c', 1)])).status).toBe(200);
    const full = await push([noteChange('4', 'd', 1)]);
    expect(full.status).toBe(413);
    expect(((await full.json()) as { error: { code: string } }).error.code).toBe('storage_full');
    // 沒存進去，原本的三筆都在
    expect((await user.sync(0, [])).changes.map((c) => c.key)).toEqual(['1', '2', '3']);
    // 改已經有的那幾筆、刪掉一筆都照樣同步（刪掉的留著同步給其他裝置，所以不會空出位子）
    expect((await push([noteChange('1', 'a2', 2), { collection: 'notes', key: '2', updatedAt: 2, deleted: true }])).status).toBe(200);
    expect((await push([noteChange('4', 'd', 1)])).status).toBe(413);
  });

  it('refuses uploads that would take the account over its size cap', async () => {
    await start({ maxBytes: 1000 });
    expect((await push([noteChange('1', 'small', 1)])).status).toBe(200);
    // 亂數的字壓縮不了，存起來一定超過 1000 位元組
    const big: SyncChange = { collection: 'notes', key: '2', updatedAt: 1, deleted: false, data: { ...note('big'), explanation: randomBytes(700).toString('hex') } };
    expect((await push([big])).status).toBe(413);
    expect((await user.sync(0, [])).changes.map((c) => c.key)).toEqual(['1']);
    // 換成小的照樣可以
    expect((await push([noteChange('1', 'still small', 2)])).status).toBe(200);
  });

  it('limits how often one account can sync', async () => {
    await start({ perMinute: 2 });
    expect((await push([])).status).toBe(200);
    expect((await push([])).status).toBe(200);
    const res = await push([]);
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('60');
    // 別的帳號不受影響
    const other = new TestClient(limited.app);
    await other.register('other-limits@example.com');
    expect((await other.request('POST', '/api/sync', { cursor: 0, changes: [] })).status).toBe(200);
    // 一分鐘後又可以
    limited.clock.now = new Date(limited.clock.now.getTime() + 61_000);
    expect((await push([])).status).toBe(200);
  });
});
