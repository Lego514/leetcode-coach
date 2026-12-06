import { Hono } from 'hono';
import { afterEach, describe, expect, it } from 'vitest';
import { EDGE_CLIENT_IP_HEADER, EDGE_SECRET_HEADER } from '../../shared/edge';
import { clientIp } from '../src/http';
import { startTestServer, TestClient, type TestServer } from './helpers';

const SECRET = 'a-long-random-secret-shared-with-the-worker';

/** 用一個小 app 看 clientIp 從這些標頭算出哪個 IP */
async function ipFrom(headers: Record<string, string>, deps: { trustProxy: boolean; edgeSecret?: string }): Promise<string> {
  const app = new Hono();
  app.get('/', (c) => c.text(clientIp(c, deps)));
  return (await app.request('/', { headers })).text();
}

describe('client IP', () => {
  it('uses the first X-Forwarded-For address when no edge secret is set, as before', async () => {
    expect(await ipFrom({ 'x-forwarded-for': '203.0.113.7, 198.51.100.9' }, { trustProxy: true })).toBe('203.0.113.7');
  });

  it('trusts the Worker’s client IP header only when the edge secret matches', async () => {
    const signed = { [EDGE_SECRET_HEADER]: SECRET, [EDGE_CLIENT_IP_HEADER]: '203.0.113.7', 'x-forwarded-for': '203.0.113.7, 104.28.1.1' };
    expect(await ipFrom(signed, { trustProxy: true, edgeSecret: SECRET })).toBe('203.0.113.7');

    // 密碼不對或沒帶：Worker 的標頭和 X-Forwarded-For 的第一個都可能是用戶端自己填的，改用 Render 的代理加在最後的那個
    const forged = { [EDGE_SECRET_HEADER]: 'guess', [EDGE_CLIENT_IP_HEADER]: '1.1.1.1', 'x-forwarded-for': '1.1.1.1, 198.51.100.9' };
    expect(await ipFrom(forged, { trustProxy: true, edgeSecret: SECRET })).toBe('198.51.100.9');
    expect(await ipFrom({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2, 198.51.100.9' }, { trustProxy: true, edgeSecret: SECRET })).toBe('198.51.100.9');
  });

  it('logs once when a request carries the wrong edge secret, so a typo on one side shows up', async () => {
    const logs: string[] = [];
    const deps = { trustProxy: true, edgeSecret: SECRET, log: (message: string) => void logs.push(message) };
    const app = new Hono();
    app.get('/', (c) => c.text(clientIp(c, deps)));
    await app.request('/', { headers: { [EDGE_SECRET_HEADER]: 'typo' } });
    await app.request('/', { headers: { [EDGE_SECRET_HEADER]: 'typo' } });
    await app.request('/', { headers: { [EDGE_SECRET_HEADER]: SECRET } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('EDGE_PROXY_SECRET');
  });

  it('ignores every forwarding header when the server is not behind a proxy', async () => {
    const signed = { [EDGE_SECRET_HEADER]: SECRET, [EDGE_CLIENT_IP_HEADER]: '203.0.113.7', 'x-forwarded-for': '203.0.113.7' };
    expect(await ipFrom(signed, { trustProxy: false, edgeSecret: SECRET })).toBe('unknown');
  });
});

describe('sign-up limit with an edge secret', () => {
  let server: TestServer | undefined;
  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it('can’t be dodged by a client that reaches the server directly and makes up addresses', async () => {
    server = await startTestServer({ trustProxy: true, edgeSecret: SECRET });
    const signUp = (i: number, headers: Record<string, string>) =>
      new TestClient(server!.app).request('POST', '/api/auth/register', { email: `user${i}@example.com`, password: 'correct horse battery' }, headers);

    // 直接連到 Render：每次都在前面填一個不同的 IP，Render 的代理把真的 IP 加在最後
    for (let i = 0; i < 10; i += 1) {
      expect((await signUp(i, { 'x-forwarded-for': `10.0.0.${i}, 198.51.100.9` })).status).toBe(201);
    }
    expect((await signUp(10, { 'x-forwarded-for': '10.0.0.99, 198.51.100.9' })).status).toBe(429);

    // 經過 Worker 的使用者各算各的，就算 Render 看到的是同一個 Worker 的 IP
    const viaWorker = (ip: string) => ({ [EDGE_SECRET_HEADER]: SECRET, [EDGE_CLIENT_IP_HEADER]: ip, 'x-forwarded-for': `${ip}, 198.51.100.9` });
    expect((await signUp(11, viaWorker('203.0.113.50'))).status).toBe(201);
    expect((await signUp(12, viaWorker('203.0.113.51'))).status).toBe(201);
  });
});
