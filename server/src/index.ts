import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createClaudeBehavioralFeedback, createClaudeFeedback, createClaudeFollowUp } from './ai/feedback';
import { createApp } from './app';
import { createBrevoMailer } from './mail/brevo';
import { openDatabase } from './db/client';
import { migrate } from './db/migrate';
import { loadEnv } from './env';
import { flushMonitoring, initMonitoring } from './monitoring';
import { createWebPushSender } from './push/webpush';

// src/index.ts 與建置後的 dist/index.js 都在 server/ 底下一層
const serverRoot = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');

const env = loadEnv(process.env, serverRoot);
const reportError = initMonitoring(env.sentryDsn, env.release);
/** 寫進 log；有錯誤物件時也送到錯誤追蹤 */
const logError = (message: string, error?: unknown) => {
  console.error(message, error);
  if (error !== undefined) reportError?.(error, message);
};
const database = await openDatabase(env.databaseUrl);
await migrate(database.db, path.join(serverRoot, 'migrations'), (m) => console.log(m));

const app = createApp({
  db: database.db,
  allowedOrigins: env.allowedOrigins,
  secureCookies: env.production,
  trustProxy: env.trustProxy,
  edgeSecret: env.edgeProxySecret,
  staticDir: env.staticDir,
  adminEmails: env.adminEmails,
  log: logError,
  github:
    env.githubClientId && env.githubClientSecret && env.appUrl
      ? {
          clientId: env.githubClientId,
          clientSecret: env.githubClientSecret,
          appUrl: env.appUrl,
          oauthBaseUrl: env.githubOauthUrl,
          apiBaseUrl: env.githubApiUrl,
        }
      : undefined,
  mail:
    env.brevoApiKey && env.mailFrom && env.appUrl
      ? {
          send: createBrevoMailer({ apiKey: env.brevoApiKey, fromEmail: env.mailFrom, fromName: env.mailFromName }),
          appUrl: env.appUrl,
        }
      : undefined,
  push:
    env.vapidPublicKey && env.vapidPrivateKey && (env.vapidSubject || env.appUrl)
      ? {
          publicKey: env.vapidPublicKey,
          send: createWebPushSender(env.vapidPublicKey, env.vapidPrivateKey, env.vapidSubject || env.appUrl!),
          cronSecret: env.cronSecret,
        }
      : undefined,
  ai: env.anthropicApiKey
    ? {
        generate: createClaudeFeedback(env.anthropicApiKey, logError),
        generateBehavioral: createClaudeBehavioralFeedback(env.anthropicApiKey, logError),
        followUp: createClaudeFollowUp(env.anthropicApiKey, logError),
        dailyLimit: env.aiDailyLimit,
        allowedEmails: env.aiAllowedEmails,
      }
    : undefined,
});

const server = serve({ fetch: app.fetch, port: env.port }, (info) => {
  const storage = database.kind === 'pglite' ? `PGlite（${env.databaseUrl.slice('pglite:'.length)}）` : 'PostgreSQL';
  console.log(`API listening on http://localhost:${info.port}，資料庫：${storage}`);
  if (env.staticDir) console.log(`Serving web app from ${env.staticDir}`);
  if (env.trustProxy) {
    console.log(
      env.edgeProxySecret
        ? 'Client IP: from the Cloudflare Worker when it signs the request (EDGE_PROXY_SECRET); otherwise the address Render’s proxy saw'
        : 'Client IP: first X-Forwarded-For address (EDGE_PROXY_SECRET not set, so direct requests can pick their own)',
    );
  }
  console.log(reportError ? 'Error monitoring on (Sentry)' : 'Error monitoring off (SENTRY_DSN not set)');
  console.log(
    env.githubClientId && env.githubClientSecret
      ? `GitHub sign-in on, callback ${env.appUrl}/api/auth/github/callback`
      : 'GitHub sign-in off (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET not set)',
  );
  if (!env.vapidPublicKey || !env.vapidPrivateKey) console.log('Daily reminders off (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY not set)');
  else if (!env.cronSecret) console.log('Daily reminders: people can turn them on, but nothing sends them until CRON_SECRET is set');
  else console.log('Daily reminders on; GitHub Actions calls POST /api/push/send-due every hour');
  if (!env.anthropicApiKey) console.log('AI feedback off (ANTHROPIC_API_KEY not set)');
  else if (env.aiAllowedEmails === '*') console.log(`AI feedback on for every account, ${env.aiDailyLimit} per user per day`);
  else if (env.aiAllowedEmails.length === 0) console.log('AI feedback on, but AI_ALLOWED_EMAILS is empty, so no account can use it');
  else console.log(`AI feedback on for ${env.aiAllowedEmails.length} account(s), ${env.aiDailyLimit} per user per day`);
  console.log(
    env.adminEmails.length > 0
      ? `Report inbox on for ${env.adminEmails.length} admin account(s)`
      : 'Report inbox off (ADMIN_EMAILS not set); reports are still saved',
  );
  console.log(
    env.brevoApiKey && env.mailFrom
      ? `Password reset email on, from ${env.mailFrom}`
      : 'Password reset email off (BREVO_API_KEY / MAIL_FROM not set)',
  );
});

server.on('error', async (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${env.port} is already in use. Stop the other process or set PORT to a different number.`);
  } else {
    console.error('Server error', err);
  }
  await database.close();
  process.exit(1);
});

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  console.log(`Received ${signal}, shutting down`);
  server.close();
  await database.close();
  await flushMonitoring();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
