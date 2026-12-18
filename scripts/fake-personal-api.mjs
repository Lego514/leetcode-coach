// 個人 API 的假伺服器：給桌面 To-Do 這類程式在本機測試，不用帳號、不用開整個 App。
// 回應來自 docs/api-examples/ 的範例（用示範資料經過真的 API 產生的），格式跟正式的一樣。
//
//   node scripts/fake-personal-api.mjs          # http://localhost:4330
//   FAKE_API_PORT=5000 node scripts/fake-personal-api.mjs
//
// 金鑰：Authorization: Bearer lcc_fake_desktop_key_for_local_testing_only_0000
// 測試用的開關（正式的 API 沒有）：
//   GET 加 ?fake=sprint            今天的計畫換成衝刺中的範例
//   GET 加 ?fake=<錯誤>             直接回那個錯誤：unauthorized、invalid-token、expired、scope、rate-limited、unavailable
//   POST /fake/sync                模擬別台裝置同步了新的變更（改一筆、刪一筆、多一筆），dataVersion 會變
//   POST /fake/reset               回到一開始
// 說明在 docs/api.md 的「Testing without an account」。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const port = Number(process.env.FAKE_API_PORT ?? 4330);
const TOKEN = 'lcc_fake_desktop_key_for_local_testing_only_0000';
const MAX_LIMIT = 500;
const DEFAULT_LIMIT = 100;

const load = (name) => JSON.parse(readFileSync(new URL(`../docs/api-examples/${name}`, import.meta.url), 'utf8'));
const today = { default: load('today.json'), taipei: load('today-taipei.json'), sprint: load('today-sprint.json') };
const allAttempts = load('attempts-all.json');
const changes = load('attempts-changes.json');
const errors = load('errors.json');

const ERROR_FLAGS = {
  unauthorized: 'missing key',
  'invalid-token': 'wrong or revoked key',
  expired: 'expired key',
  scope: 'scope not granted',
  'rate-limited': 'too many requests',
  unavailable: 'server waking up or down (from the Cloudflare edge)',
};

/** 練習紀錄的流水號：每筆一個遞增的游標，跟正式的版本號一樣只會變大 */
let feed;
let dataVersion;
function reset() {
  feed = allAttempts.items.map((item, i) => ({ cursor: i + 1, item }));
  dataVersion = allAttempts.dataVersion;
}
reset();

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

function sendError(res, label) {
  const { status, headers, body } = errors[label];
  const present = Object.fromEntries(Object.entries(headers).filter(([, value]) => value !== null));
  send(res, status, body, present);
}

function validTimeZone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz.length > 0 && tz.length <= 64;
  } catch {
    return false;
  }
}

function getToday(url, req, res) {
  const tz = url.searchParams.get('tz') ?? 'America/New_York';
  if (!validTimeZone(tz)) return sendError(res, 'bad time zone');
  const base = url.searchParams.get('fake') === 'sprint' ? today.sprint : tz === 'Asia/Taipei' ? today.taipei : today.default;
  // 假的：別的時區只換 timezone 欄位，日期和 dayEndsAt 照範例
  const body = { ...base, generatedAt: new Date().toISOString(), dataVersion, timezone: tz };
  const etag = `"${createHash('sha256').update(JSON.stringify({ ...body, generatedAt: null })).digest('base64url').slice(0, 32)}"`;
  if (req.headers['if-none-match'] === etag) return send(res, 304, undefined, { etag });
  return send(res, 200, body, { etag });
}

function getAttempts(url, res) {
  const cursorParam = url.searchParams.get('cursor') ?? '';
  const limitParam = url.searchParams.get('limit') ?? '';
  if (cursorParam !== '' && !/^\d{1,15}$/.test(cursorParam)) return sendError(res, 'bad cursor');
  const limit = limitParam === '' ? DEFAULT_LIMIT : Number(limitParam);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) return sendError(res, 'bad cursor');
  const cursor = cursorParam === '' ? 0 : Number(cursorParam);
  const after = feed.filter((entry) => entry.cursor > cursor);
  const page = after.slice(0, limit);
  return send(res, 200, {
    apiVersion: 1,
    generatedAt: new Date().toISOString(),
    dataVersion,
    items: page.map((entry) => entry.item),
    nextCursor: String(page.length > 0 ? page[page.length - 1].cursor : cursor),
    hasMore: after.length > limit,
  });
}

/** 別台裝置同步了：改過、刪掉的紀錄排到最後面再出現一次，跟正式的一樣 */
function fakeSync(res) {
  const changed = new Set(changes.items.map((item) => item.uid));
  const last = feed.length > 0 ? feed[feed.length - 1].cursor : 0;
  feed = [...feed.filter((entry) => !changed.has(entry.item.uid)), ...changes.items.map((item, i) => ({ cursor: last + i + 1, item }))];
  dataVersion = String(Number(dataVersion) + changes.items.length);
  send(res, 200, { dataVersion });
}

createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  if (url.pathname === '/health') return send(res, 200, { ok: true });
  if (req.method === 'POST' && url.pathname === '/fake/sync') return fakeSync(res);
  if (req.method === 'POST' && url.pathname === '/fake/reset') {
    reset();
    return send(res, 200, { dataVersion });
  }
  if (req.method !== 'GET' || !url.pathname.startsWith('/api/v1/')) {
    return send(res, 404, { error: { code: 'not_found', message: 'Not found' } });
  }

  const flag = ERROR_FLAGS[url.searchParams.get('fake') ?? ''];
  if (flag) return sendError(res, flag);
  const auth = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '');
  if (!auth) return sendError(res, 'missing key');
  if (auth[1] !== TOKEN) return sendError(res, 'wrong or revoked key');

  if (url.pathname === '/api/v1/today') return getToday(url, req, res);
  if (url.pathname === '/api/v1/attempts') return getAttempts(url, res);
  if (url.pathname === '/api/v1/stats') return sendError(res, 'stats not available yet');
  return send(res, 404, { error: { code: 'not_found', message: 'Not found' } });
}).listen(port, () => {
  process.stdout.write(`Fake personal API on http://localhost:${port} (key ${TOKEN})\n`);
});
