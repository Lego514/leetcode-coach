import { Hono } from 'hono';
import { syncRequestSchema, validateChange, type SyncChange } from '../../../shared/protocol';
import { RateLimiter } from '../auth/rate-limit';
import { HttpError, readJson, requireUser, type AppDeps, type AppEnv } from '../http';
import type { SyncLimits } from './limits';
import { sync } from './service';

export function syncRoutes(deps: AppDeps, limits: SyncLimits) {
  // 每個帳號每分鐘幾次；用帳號算，不用 IP（同一個人好幾台裝置、換網路都是同一個帳號）
  const limiter = new RateLimiter(limits.perMinute, 60 * 1000, () => deps.now().getTime());
  return new Hono<AppEnv>().post('/', requireUser(deps), async (c) => {
    const userId = c.get('user').id;
    const hit = limiter.hit(userId);
    if (!hit.allowed) {
      throw new HttpError(429, 'rate_limited', 'Syncing too often, try again later', { 'Retry-After': String(hit.retryAfterSec) });
    }
    const request = await readJson(c, syncRequestSchema);
    const changes: SyncChange[] = [];
    for (const [index, raw] of request.changes.entries()) {
      const result = validateChange(raw);
      if (!result.ok) throw new HttpError(400, 'invalid_request', `changes.${index}: ${result.message}`);
      changes.push(result.change);
    }
    return c.json(await sync(deps.db, userId, request.cursor, changes, limits));
  });
}
