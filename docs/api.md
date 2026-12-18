# Personal API

A read-only API that lets your own programs, such as a desktop to-do app, read your LeetCode Coach progress: what to review and solve today, whether you practiced today, your streak, and every attempt. Back to the [README](../README.md).

- Base URL: `https://coach.legoli.dev/api/v1` (the `workers.dev` and `onrender.com` addresses work too).
- Version 1. Fields may be added within v1; anything that would break a client goes to `/api/v2`.
- Every response is computed from what your devices have synced. Practice saved offline shows up after that device syncs.
- The plan comes from the same function as the app's Today page (`buildDailyPlan` in `src/lib/dailyPlan.ts`), so the API and the app list the same problems.

## Keys

Create a key on the **Account** page under **Personal API keys** (you need to be signed in). The full key is shown once; copy it then. Afterwards only its first characters (`lcc_Ab3d…`) are shown.

| | |
|---|---|
| Format | `lcc_` + 43 characters. The server stores only its SHA-256 hash. |
| Send it as | `Authorization: Bearer lcc_…` on every request. Cookies are ignored. |
| Expires after | 30, 90 (default) or 365 days. Expired keys stop working; create a new one. |
| At most | 5 active keys per account. |
| Revoke | **Revoke** on the Account page. It stops working on the next request. Resetting your password revokes every key. |
| What a key can do | Read only. A key cannot sign in, write data, or manage keys. |

Scopes, chosen when the key is created:

| Scope | Allows |
|---|---|
| `today:read` | `GET /api/v1/today` |
| `attempts:read` | `GET /api/v1/attempts` |
| `stats:read` | `GET /api/v1/stats` (planned; answers `501` for now) |

### Call it from a local program, not a web page

The API sends no CORS headers, so a web page on another site cannot read it. Call it from a local process, such as the Node.js side of a desktop app, and keep the key out of anything that runs in a browser.

```js
// Node 18+
const res = await fetch('https://coach.legoli.dev/api/v1/today?tz=America/New_York', {
  headers: { authorization: `Bearer ${process.env.LEETCODE_COACH_KEY}` },
});
if (!res.ok) throw new Error((await res.json()).error.code);
const today = await res.json();
console.log(today.reviews.items.map((p) => p.title));
```

### Rate limits

- 60 requests a minute per key.
- 20 requests a minute per IP address with a missing or wrong key. After that, that address gets `429` until the minute is up, even with a right key.

A `429` carries `Retry-After` (seconds). Polling every 5 to 15 minutes is plenty.

## What the API never returns

Notes, code you saved, transcripts, explanations, AI feedback and follow-up conversations, the note about where you got stuck, behavioral stories, whiteboards, and your email. Explanation practice is used only to work out the schedule, the same way the app does.

## Freshness

Every response has:

| Field | Meaning |
|---|---|
| `apiVersion` | `1`. |
| `generatedAt` | When the server computed this response. |
| `dataVersion` | A string of digits that grows whenever anything in your account syncs (added, changed or deleted). Compare it with `===` to know whether your data changed; don't do arithmetic with it. It can change without changing the response, for example when you edit a note. |

`GET /today` also has:

| Field | Meaning |
|---|---|
| `date` | Today in the requested time zone. |
| `dayEndsAt` | When that day ends. After this, fetch again: the plan, `practiced` and the streak belong to the new day. |
| `ETag` header | Send it back as `If-None-Match`. If nothing in the response changed (ignoring `generatedAt`), you get `304 Not Modified` with no body. |

How fresh the data is:

- **Your practice** is on the server once the device that recorded it syncs. The app syncs a few seconds after you save something, every 5 minutes while it's on screen, and when it comes back online or is reopened. Practice recorded offline keeps the day it was recorded on, so a past day can change after a late sync.
- **The server** may be asleep outside working hours (Render's free plan). The first request after a sleep can take 20 to 60 seconds, or get `503 unavailable` with `Retry-After: 30` from the Cloudflare edge. Retry after that many seconds and keep showing the last data you had.
- **Responses** have `Cache-Control: no-store`. If you cache them, key the cache by `dataVersion` and `date`.

## Time zones and days

`GET /today` takes `?tz=` with an IANA time zone name such as `America/New_York` or `Asia/Taipei`. The default is `America/New_York`. A name that isn't a real IANA zone gets `400 invalid_request`.

- The day changes at local midnight in that zone, with daylight saving time handled: in New York, 2026-03-08 is 23 hours long and 2026-11-01 is 25 hours long, and `dayEndsAt` reflects that.
- An attempt's `day` is the local date on the device that recorded it. Ask with the time zone your devices use, or today's activity may miss attempts recorded "tomorrow" in another zone.

## GET /api/v1/today

Scope `today:read`. Example: [`today.json`](api-examples/today.json), [`today-taipei.json`](api-examples/today-taipei.json), [`today-sprint.json`](api-examples/today-sprint.json).

### `activity`: what you did today

| Field | Meaning |
|---|---|
| `practiced` | Today counts for the streak. Any problem practiced, any flashcards, or a behavioral answer said out loud. Marking problems you solved before doesn't count. |
| `portions` | How much you did, as the streak counts it: each different problem is one, each 5 flashcards is one, each behavioral answer is one, at least one if you did anything. |
| `codingPracticed` | You wrote code today: practice, review or full mock interview. Recall-only reviews and marked problems don't count. |
| `coding.problems` / `coding.attempts` | Different problems written / times written. |
| `coding.solo`, `hint`, `solution`, `notYet` | How each coding attempt went: solved alone, with a hint, after seeing the solution, not yet understood. |
| `recalled` | Reviews where you only recalled the approach without writing code. |
| `cards.reviews` / `cards.rounds` | Flashcards answered / full rounds of 5. |
| `speaking.explanations` | Times you explained a solution out loud (or typed it). These don't count as portions, the same as in the app. |
| `speaking.mockInterviews` | Full mock interviews. |
| `speaking.behavioral` | Behavioral answers practiced. |
| `imported` | Problems marked as solved before using the app. Never counted as practice. |

### `streak`

| Field | Meaning |
|---|---|
| `days` | Days in a row. If you haven't practiced yet today, it counts up to yesterday. Days covered by a streak freeze or made up later aren't counted. |
| `freezes` | Streak freezes saved. |
| `pendingMakeUps` | Missed days with no freeze left that can still be made up: do one extra portion by `deadline`. |

### `reviews`: what to review today

`items` is today's list in the app's order (most likely to be forgotten first), within your daily cap. Each item has the problem (`id`, `title`, `slug`, `url`, `difficulty`, `premium`, `custom`, `pattern`) and:

| Field | Meaning |
|---|---|
| `dueOn` | The day the schedule put it on. |
| `overdueDays` | Days past `dueOn`; `0` if due today. |
| `status` | `due`: due today. `overdue`: past due, so recall has dropped below your target. `confirm`: last time was shaky, so it came back early to confirm; not overdue. `sprintEarly`: during an interview sprint, it would be forgotten by the interview, so it was pulled forward. |
| `rewrite` | Last time needed a hint or the solution: write it from scratch without notes. |
| `lastRating` | `solo`, `hint`, `solution` or `fail`. |
| `lastPracticedOn` | Last day practiced. |

Also: `dueTotal` (everything due, including what's over the cap), `later` (left for later because of the cap), `doneToday`, `dailyCap` (`null` if there's no cap).

### `newProblems`: what to start today

`items` are today's new problems not started yet, in order. `reason` is `next` (next in your list), `mix` (another pattern mixed in), `reinforce` (one more from a pattern you often get stuck on), `focus` (your focus pattern) or `topUp` (a Medium filling in when the list has no Easy left). `pattern` is included only if you turned on showing patterns in the app's settings, because in an interview nobody tells you the pattern.

Also: `dailyGoal`, `startedToday`, `untouched` (problems in the list never started), `list` (the problem list you study), `easierToday` (fewer Mediums today because recent ones needed hints).

### `sprint`

`null` without an interview sprint. Otherwise `interviewDate`, `daysLeft` (0 on the day, negative after), `phase` (`learn`, `review` for the last review-only days, `null` on and after the interview day) and `minutesToday`.

## GET /api/v1/attempts

Scope `attempts:read`. Every practice attempt, in the order the server received changes. Examples: [`attempts-first-page.json`](api-examples/attempts-first-page.json), [`attempts-next-page.json`](api-examples/attempts-next-page.json), [`attempts-changes.json`](api-examples/attempts-changes.json), [`attempts-all.json`](api-examples/attempts-all.json).

| Query | |
|---|---|
| `cursor` | `nextCursor` from your last response. Leave it out to start from the beginning. |
| `limit` | 1 to 500, default 100. |

Response: `items`, `nextCursor` (save it), `hasMore` (fetch again right away with the new cursor).

When an attempt is added, edited or deleted on any device, it appears again after your cursor, with its latest content. A deleted attempt comes back as `{ "uid", "deleted": true, "changedAt" }`. To keep a local copy:

```js
let cursor = loadCursor(); // '' the first time
for (;;) {
  const page = await get(`/api/v1/attempts?limit=500${cursor ? `&cursor=${cursor}` : ''}`);
  for (const item of page.items) {
    if (item.deleted) localAttempts.delete(item.uid);
    else localAttempts.set(item.uid, item); // replaces an older copy
  }
  cursor = page.nextCursor;
  saveCursor(cursor);
  if (!page.hasMore) break;
}
```

With no new changes, you get an empty page and the same `nextCursor`. Treat the cursor as an opaque string of digits.

Each attempt:

| Field | Meaning |
|---|---|
| `uid` | Stable across devices and edits. |
| `changedAt` | When it was last saved or changed, by the device's clock. |
| `problemId`, `title` | `title` is `null` if the problem is no longer in the catalog (for example a deleted custom problem). |
| `day`, `at` | The local day on the recording device, and the exact time. |
| `mode` | `practice`, `review`, `mock` (full mock interview), `import` (marked as solved before) or `explain` (old records). |
| `countsAsPractice` | `false` for `import`. |
| `coding` | Wrote code: not `import`, not `explain`, not recall-only. |
| `rating` | `solo` (solved alone), `hint`, `solution` (saw the solution), `fail` (not yet). |
| `minutes`, `hints`, `sawSolution` | Time spent (`null` if not recorded), hint levels opened, saw the solution. |
| `stuck` | Where you got stuck: `pattern`, `optimize`, `implement`, `syntax`, `logic`, or `time` on old records. |
| `recalled` | Recall-only review, no code written. |
| `editedAt` | When it was edited afterwards; `null` if never. |

## GET /api/v1/stats (planned)

Scope `stats:read`. Reserved for the next version and answers `501 not_implemented` for now. The plan is `GET /api/v1/stats?range=30d` with, over the range:

- the share of attempts solved alone (independent completion rate),
- the share that used hints or the solution,
- median and typical solving time, overall and by difficulty,
- weakest patterns, by where you got stuck and how often you needed help.

## Errors

Every error has the same body, and the status code says what kind it is:

```json
{ "error": { "code": "insufficient_scope", "message": "This key does not have the attempts:read scope" } }
```

`message` is for people and may change; use `code`. All of them, with real headers: [`errors.json`](api-examples/errors.json).

| Status | `code` | What to do |
|---|---|---|
| 400 | `invalid_request` | Fix the query (`tz`, `cursor`, `limit`). |
| 401 | `unauthorized` | Send `Authorization: Bearer lcc_…`. |
| 401 | `invalid_token` | The key is wrong or revoked. Ask for a new one. |
| 401 | `token_expired` | Create a new key. |
| 403 | `insufficient_scope` | The key doesn't have the scope; create one that does. |
| 429 | `rate_limited` | Wait `Retry-After` seconds. |
| 501 | `not_implemented` | The endpoint is planned but not available yet. |
| 503 | `unavailable` | The server is waking up or down. Wait `Retry-After` seconds and keep the last data. |
| 500 | `server_error` | Try again later. |

`401` responses carry a `WWW-Authenticate: Bearer` header, as OAuth 2.0 bearer tokens do.

## Testing without an account

Two ways to try a client without real data:

1. **The examples** in [`api-examples/`](api-examples/) are real responses, made by running the demo data through the real server (`server/test/apiExamples.test.ts`, which fails if they go stale).
2. **The fake server** serves those examples like the real API, with the same paging, `ETag`, errors and checks:

   ```bash
   node scripts/fake-personal-api.mjs     # http://localhost:4330, or set FAKE_API_PORT
   ```

   Key: `lcc_fake_desktop_key_for_local_testing_only_0000`. Extra switches, which the real API doesn't have:

   | | |
   |---|---|
   | `?fake=sprint` on `/today` | the sprint example |
   | `?fake=unauthorized`, `invalid-token`, `expired`, `scope`, `rate-limited`, `unavailable` | that error |
   | `POST /fake/sync` | another device synced: one attempt edited, one deleted, one added; `dataVersion` changes |
   | `POST /fake/reset` | back to the start |

   Other time zones only change the `timezone` field there; the real API recomputes the day.

`server/test/fakePersonalApi.test.ts` checks the fake server against the same schemas (`shared/personalApi.ts`) as the real one.

## Where the code is

- `server/src/personalApi/`: keys (`tokens.ts`), reading your synced records (`records.ts`), building responses (`responses.ts`), routes (`routes.ts`).
- `shared/personalApi.ts`: constants and the zod schemas of every response.
- `src/lib/dailyPlan.ts`, `src/lib/activity.ts`: the plan and today's activity, shared with the app.
- `src/components/ApiKeys.tsx`: the Account page section.
- `server/migrations/0007_api_tokens.sql`: the `api_tokens` table.
