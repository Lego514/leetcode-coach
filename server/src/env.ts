import { existsSync } from 'node:fs';
import path from 'node:path';
import { EDGE_SECRET_MIN_LENGTH } from '../../shared/edge';

export interface Env {
  port: number;
  /** postgres://… 連到 PostgreSQL；pglite:<資料夾> 或 pglite:memory 使用內嵌的 PGlite */
  databaseUrl: string;
  /** 允許發出寫入請求的網頁來源 */
  allowedOrigins: string[];
  production: boolean;
  /** 在反向代理後面時，從 X-Forwarded-For 取得使用者 IP */
  trustProxy: boolean;
  /**
   * Cloudflare Worker 和伺服器共用的密碼：Worker 轉的請求帶著它，伺服器才相信 Worker 給的使用者 IP；
   * 直接連到 Render 的請求改用 Render 的代理看到的 IP。沒設定時照舊用 X-Forwarded-For 的第一個。
   */
  edgeProxySecret?: string;
  /** 前端建置結果的資料夾；有設定時由這個服務一起提供網頁 */
  staticDir?: string;
  /** 沒有設定就停用 AI 回饋 */
  anthropicApiKey?: string;
  /** 每位使用者每天最多幾次 AI 回饋 */
  aiDailyLimit: number;
  /**
   * 可以使用 AI 回饋的帳號 email；'*' 表示所有登入的帳號。
   * 沒設定就是空名單，沒有人能用，免得忘了設定時費用被別人用掉。
   */
  aiAllowedEmails: string[] | '*';
  /** 沒有設定就停用忘記密碼 */
  brevoApiKey?: string;
  mailFrom?: string;
  mailFromName: string;
  /** 信件裡連結用的網址 */
  appUrl?: string;
  /** 可以在 app 裡看所有回報的帳號 email */
  adminEmails: string[];
  /** 用 GitHub 登入（GitHub 的 OAuth App）；兩個都有才啟用 */
  githubClientId?: string;
  githubClientSecret?: string;
  /** 換成假的 GitHub（端對端測試用） */
  githubOauthUrl?: string;
  githubApiUrl?: string;
  /** 錯誤追蹤（Sentry）；沒設定就不啟用 */
  sentryDsn?: string;
  /** 這一版的 commit（Render 會提供），讓錯誤對到版本 */
  release?: string;
  /** 每日提醒的推播金鑰（npx web-push generate-vapid-keys 產生）；兩個都有才啟用 */
  vapidPublicKey?: string;
  vapidPrivateKey?: string;
  /** 推播服務聯絡得到你的 mailto: 或網址；沒設定用 APP_URL */
  vapidSubject?: string;
  /** 排程呼叫 /api/push/send-due 時要帶的密碼 */
  cronSecret?: string;
}

export class EnvError extends Error {}

export function loadEnv(source: NodeJS.ProcessEnv, serverRoot: string): Env {
  const production = source.NODE_ENV === 'production';

  const port = Number(source.PORT ?? 8787);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new EnvError(`PORT is invalid: ${source.PORT}`);

  const databaseUrl = source.DATABASE_URL?.trim() || (production ? '' : `pglite:${path.join(serverRoot, '.data', 'pglite')}`);
  if (!databaseUrl) throw new EnvError('DATABASE_URL is required in production');

  // Render 會自動提供 RENDER_EXTERNAL_URL，其他平台請設定 APP_ORIGINS
  const origins = source.APP_ORIGINS ?? source.RENDER_EXTERNAL_URL ?? (production ? '' : 'http://localhost:5173');
  const allowedOrigins = origins
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (production && allowedOrigins.length === 0) throw new EnvError('APP_ORIGINS is required in production');

  const defaultStatic = path.resolve(serverRoot, '..', 'dist');
  const staticDir = source.STATIC_DIR ? path.resolve(source.STATIC_DIR) : production && existsSync(defaultStatic) ? defaultStatic : undefined;

  const aiDailyLimit = Number(source.AI_DAILY_LIMIT ?? 20);
  if (!Number.isInteger(aiDailyLimit) || aiDailyLimit < 1 || aiDailyLimit > 1000) {
    throw new EnvError(`AI_DAILY_LIMIT is invalid: ${source.AI_DAILY_LIMIT}`);
  }

  const edgeProxySecret = source.EDGE_PROXY_SECRET?.trim() || undefined;
  if (edgeProxySecret && edgeProxySecret.length < EDGE_SECRET_MIN_LENGTH) {
    throw new EnvError(`EDGE_PROXY_SECRET must be at least ${EDGE_SECRET_MIN_LENGTH} characters`);
  }

  const adminEmails = parseAllowedEmails(source.ADMIN_EMAILS);
  if (adminEmails === '*') throw new EnvError('ADMIN_EMAILS must list email addresses, not *');

  return {
    port,
    databaseUrl,
    allowedOrigins,
    production,
    trustProxy: source.TRUST_PROXY ? source.TRUST_PROXY === '1' : production,
    edgeProxySecret,
    staticDir,
    anthropicApiKey: source.ANTHROPIC_API_KEY?.trim() || undefined,
    brevoApiKey: source.BREVO_API_KEY?.trim() || undefined,
    mailFrom: source.MAIL_FROM?.trim() || undefined,
    mailFromName: source.MAIL_FROM_NAME?.trim() || 'LeetCode Coach',
    appUrl: source.APP_URL?.trim() || allowedOrigins[0],
    aiDailyLimit,
    aiAllowedEmails: parseAllowedEmails(source.AI_ALLOWED_EMAILS),
    adminEmails,
    githubClientId: source.GITHUB_CLIENT_ID?.trim() || undefined,
    githubClientSecret: source.GITHUB_CLIENT_SECRET?.trim() || undefined,
    githubOauthUrl: source.GITHUB_OAUTH_URL?.trim() || undefined,
    githubApiUrl: source.GITHUB_API_URL?.trim() || undefined,
    sentryDsn: source.SENTRY_DSN?.trim() || undefined,
    release: source.RENDER_GIT_COMMIT?.trim().slice(0, 7) || undefined,
    vapidPublicKey: source.VAPID_PUBLIC_KEY?.trim() || undefined,
    vapidPrivateKey: source.VAPID_PRIVATE_KEY?.trim() || undefined,
    vapidSubject: source.VAPID_SUBJECT?.trim() || undefined,
    cronSecret: source.CRON_SECRET?.trim() || undefined,
  };
}

export function parseAllowedEmails(value: string | undefined): string[] | '*' {
  const trimmed = value?.trim() ?? '';
  if (trimmed === '*') return '*';
  return trimmed
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}
