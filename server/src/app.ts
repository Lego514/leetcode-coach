import path from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { PAGE_SECURITY_HEADERS } from '../../shared/securityHeaders';
import { githubRoutes, type GithubOptions } from './auth/github';
import { authRoutes, type MailOptions } from './auth/routes';
import { aiRoutes, type AiOptions } from './ai/routes';
import type { Database } from './db/client';
import { errorBody, HttpError, requestGuard, type AppDeps, type AppEnv } from './http';
import { apiTokenRoutes, personalApiRoutes } from './personalApi/routes';
import { pushRoutes, type PushOptions } from './push/routes';
import { reportRoutes } from './reports/routes';
import { SYNC_LIMITS, type SyncLimits } from './sync/limits';
import { syncRoutes } from './sync/routes';

export interface AppOptions {
  db: Database;
  allowedOrigins: string[];
  secureCookies: boolean;
  trustProxy?: boolean;
  /** Cloudflare Worker 轉送時帶的密碼（EDGE_PROXY_SECRET）；有設定時，直接連進來的請求改用 Render 的代理看到的 IP */
  edgeSecret?: string;
  /** 前端建置結果；有設定時同一個服務也提供網頁 */
  staticDir?: string;
  /** 沒有設定時 AI 回饋停用 */
  ai?: AiOptions;
  /** 沒有設定時忘記密碼停用 */
  mail?: MailOptions;
  /** 沒有設定時不能用 GitHub 登入 */
  github?: GithubOptions;
  /** 沒有設定時不能開每日提醒 */
  push?: PushOptions;
  /** 可以看所有回報的帳號 email（小寫）；沒設定時沒有人看得到收件匣 */
  adminEmails?: string[];
  /** 每個帳號同步的上限；測試用小的值，平常用 SYNC_LIMITS */
  syncLimits?: SyncLimits;
  now?: () => Date;
  log?: (message: string, error?: unknown) => void;
}

export function createApp(options: AppOptions) {
  const deps: AppDeps = {
    db: options.db,
    allowedOrigins: options.allowedOrigins,
    secureCookies: options.secureCookies,
    trustProxy: options.trustProxy ?? false,
    edgeSecret: options.edgeSecret,
    now: options.now ?? (() => new Date()),
    log: (message, error) => log(message, error),
  };
  const log = options.log ?? ((message, error) => console.error(message, error));

  const app = new Hono<AppEnv>();

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      for (const [name, value] of Object.entries(err.headers)) c.header(name, value);
      return c.json(errorBody(err.code, err.message), err.status);
    }
    log(`Unhandled error on ${c.req.method} ${c.req.path}`, err);
    return c.json(errorBody('server_error', 'Something went wrong'), 500);
  });

  app.use('/api/*', secureHeaders());
  app.use('/api/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: 5 * 1024 * 1024,
      onError: (c) => c.json(errorBody('payload_too_large', 'Request body is too large'), 413),
    }),
  );
  app.use('/api/*', requestGuard(deps.allowedOrigins));

  app.get('/api/health', (c) => c.json({ ok: true }));
  if (options.github) app.route('/api/auth/github', githubRoutes(deps, options.github));
  app.route('/api/auth', authRoutes(deps, options.mail, { github: Boolean(options.github) }));
  app.route('/api/sync', syncRoutes(deps, options.syncLimits ?? SYNC_LIMITS));
  app.route('/api/ai', aiRoutes(deps, options.ai));
  app.route('/api/reports', reportRoutes(deps, options.adminEmails ?? []));
  app.route('/api/push', pushRoutes(deps, options.push));
  // 個人 API：用金鑰讀自己的刷題紀錄（docs/api.md）；金鑰在帳號頁管理
  app.route('/api/v1', personalApiRoutes(deps));
  app.route('/api/tokens', apiTokenRoutes(deps));
  app.all('/api/*', (c) => c.json(errorBody('not_found', 'Not found'), 404));

  if (options.staticDir) {
    // serveStatic 的 root 以目前工作目錄為基準
    const root = path.relative(process.cwd(), options.staticDir) || '.';
    // 網頁的安全標頭，跟 Cloudflare 的 public/_headers 一樣（/api 上面已經有 secureHeaders）
    app.use('*', async (c, next) => {
      await next();
      for (const [name, value] of Object.entries(PAGE_SECURITY_HEADERS)) c.header(name, value);
    });
    app.use(
      '/assets/*',
      serveStatic({
        root,
        onFound: (_path, c) => {
          c.header('Cache-Control', 'public, max-age=31536000, immutable');
        },
      }),
    );
    app.use(
      '*',
      serveStatic({
        root,
        onFound: (_path, c) => {
          c.header('Cache-Control', 'no-cache');
        },
      }),
    );
    // 用的是 hash 路由，其他網址一律回首頁
    app.get('*', serveStatic({ root, path: 'index.html' }));
  }

  return app;
}

export type App = ReturnType<typeof createApp>;
