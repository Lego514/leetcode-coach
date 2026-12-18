# Architecture

How the app is built: the code map, offline-first sync, the data model, and security. Review scheduling has [its own page](scheduling.md). Back to the [README](../README.md).

![Architecture: a React PWA stores data in IndexedDB and is served by Cloudflare Workers, which forward /api to a Hono API on Render that syncs to Neon PostgreSQL; the API calls Claude for feedback, GitHub for sign-in, Brevo for email, and browser push services for daily reminders; with your own key the browser calls the AI provider directly; the whiteboard connects over WebSockets to Cloudflare Workers for live co-editing; Sentry receives errors; GitHub Actions tests every change, including a Docker container, before Render deploys, and wakes the API hourly to send reminders](architecture.svg)

```
src/                 Web app
  data/                Static content: problems, lists, patterns, hints, edge cases, summaries, reference explanations, Python tips, interview steps and phrases, behavioral questions
  lib/                 Pure logic: scheduler (FSRS), dates, stats, catalog, practice session
    cards.ts             Flashcards: deck, Leitner boxes, picking and dealing a round
    motivation.ts        Today's goal, readiness, pattern levels, wins, weekly recap
    tree.ts              Algorithm tree: shape, growth stages, and how each problem looks
    companion.ts         Capybara: growth, head items, today's pose
    explainProgress.ts   Explanation scores over time
    dailyPlan.ts         Today's plan (reviews, new problems, sprint), shared by the Today page and the personal API
    activity.ts          What one day's practice was, for the personal API
  store/               Data layer
    db.ts                Dexie schema (v2: sync ids, outbox, sync state; v3: flashcard answers; v4: whiteboards; v5: FSRS rebuild; v6–7: behavioral stories and practice; v8–12: schedule rebuilds after scheduling rule changes)
    actions.ts           Every local write; each one also records a change in the outbox
    queries.ts           Every read, as React hooks
    tracking.ts          Local record ⇄ sync payload conversion, schedule replay
    progress.ts          Rebuilds a problem's FSRS state from its attempts
    sync.ts              Sync engine (push outbox, pull changes, apply)
    cloud.ts             Account state and automatic sync scheduling
    ownAi.ts             Your own AI key, in local storage only (never synced)
  i18n/                Locale detection, typed dictionaries (zh-TW, en), date formatting
  components/, pages/  UI (components/board/ wires the dsa-whiteboard package to storage, sync, and explain mode)
shared/              Code used by both sides: ids, the zod request/response schemas, streak rules, AI prompts and output schemas
server/              API
  src/app.ts           Hono app: security middleware, routes, static files
  src/env.ts           Settings from environment variables, and which features are on
  src/auth/            Password hashing, sessions, password reset, Sign in with GitHub, rate limiting, auth routes
  src/mail/            Brevo email client and the reset message
  src/push/            Daily reminders: Web Push subscriptions and the hourly send
  src/sync/            Sync endpoint and last-write-wins upserts
  src/ai/              Explanation, follow-up, and behavioral feedback through Claude, quota-limited routes
  src/reports/         Bug reports and the admin inbox
  src/personalApi/     Personal API: read-only keys, /api/v1/today and /api/v1/attempts (see api.md)
  src/monitoring.ts    Sentry, with personal data kept out
  src/db/              Drizzle schema, database client (PostgreSQL or PGlite), migration runner
  migrations/          Plain SQL migrations, applied in order at startup
  test/                API tests and two-device end-to-end sync tests
e2e/                 Playwright tests: practice and review, mock interview with a transcript, flashcards, whiteboard, the tree and the capybara, language, sync between two browsers, personal API keys; fake-github.mjs stands in for GitHub
scripts/screenshots/ README screenshots from demo data, and the capybara animation
scripts/fake-personal-api.mjs  A fake personal API serving docs/api-examples/, for testing desktop clients
```

On Render, one Node service serves both `/api` and the built web app. On Cloudflare, a Worker (`edge/worker.ts`) serves the same build from the edge, so it never waits for the free Render service to wake, and forwards `/api/*` to Render with cookies, redirects, and the client IP. Either way the browser only talks to its own origin, so the session cookie can be `SameSite=Lax` and the API needs no CORS. In development, Vite proxies `/api` to the API server.

## Offline-first sync

- **Writes are local first.** Every write goes to IndexedDB, together with an entry in an *outbox* in the same transaction. The outbox keeps one entry per record, with the time of the latest local change.
- **One request pushes and pulls.** `POST /api/sync` sends up to 500 outbox changes and the client's cursor. The server applies the changes, then returns every record whose version is newer than the cursor.
- **Conflicts: last write wins.** The server keeps one row per `(user, collection, key)` in a JSONB document table. An upsert replaces a row only if the incoming change is strictly newer. Rejected changes come back with the server's current copy.
- **Deletes are tombstones**, so every device learns about them and an older write cannot bring a record back.
- **Server versions come from a Postgres sequence.** Each user's sync runs under a transaction-scoped advisory lock, so versions are assigned in commit order and a cursor never skips a change.
- **Stale pulls never overwrite newer local edits.** When a pulled change arrives, the client keeps its own version if an outbox entry for that record is newer.
- **Review schedules are not synced.** They are rebuilt by replaying attempts in time order, so two devices practicing offline never overwrite each other's schedule. Flashcard schedules are rebuilt the same way from the answers.
- **First sign-in merges existing data.** On a device that already has local data, every record is queued for upload:
  - Records with a real modification time (attempts, mock sessions, notes, pattern notes, flashcard answers, whiteboards, behavioral stories and practice) keep it.
  - Records without one (settings, tags, custom problems) are sent with time 0. If the account already has that record, the account's version wins.
- **Audio recordings stay on the device.**

Known limitation: conflicts are decided by each device's clock.

## Data model

The server keeps accounts in ordinary relational tables. Everything you create lives in one document table, `records`, keyed by user, collection, and key. A new kind of data is a new collection with a zod schema in `shared/protocol.ts`, not a migration.

```mermaid
erDiagram
  users ||--o{ sessions : "signs in with"
  users ||--o{ oauth_accounts : "links"
  users ||--o{ password_resets : "resets with"
  users ||--o{ records : "syncs"
  users ||--o{ ai_usage : "uses AI"
  users ||--o{ push_subscriptions : "is reminded on"
  users ||--o{ api_tokens : "reads with"
  users |o--o{ reports : "files"

  users {
    uuid id PK
    text email UK
    text password_hash "null for GitHub-only accounts"
  }
  sessions {
    text id PK "SHA-256 of the token"
    uuid user_id FK
    timestamptz expires_at
  }
  oauth_accounts {
    text provider PK "github"
    text provider_user_id PK
    uuid user_id FK "one per provider"
    text username
  }
  password_resets {
    text id PK "SHA-256 of the token"
    uuid user_id FK
    timestamptz expires_at
    timestamptz used_at
  }
  records {
    uuid user_id PK, FK
    text collection PK "attempts, mocks, notes, ..."
    text key PK
    jsonb data "checked by a zod schema"
    boolean deleted "tombstone"
    bigint updated_at "client time, last write wins"
    bigint version "server sequence, sync cursor"
  }
  ai_usage {
    uuid user_id PK, FK
    date day PK "UTC"
    int requests "daily quota"
    bigint input_tokens
    bigint output_tokens
  }
  push_subscriptions {
    text endpoint PK "one per device"
    uuid user_id FK
    smallint hour "local hour to remind"
    text time_zone
    date last_sent_day
  }
  api_tokens {
    uuid id PK
    uuid user_id FK
    text token_hash UK "SHA-256 of the key"
    text_array scopes "today:read, attempts:read, stats:read"
    timestamptz expires_at
    timestamptz revoked_at
  }
  reports {
    uuid id PK
    uuid user_id FK "null when signed out"
    text kind
    text message
    timestamptz resolved_at
  }
```

In the browser, each collection is an IndexedDB table, and every row is one `records` document. Problems, patterns, and flashcards ship with the app (your own problems are the `customProblems` collection). The review schedule, `progress`, is never stored on the server: it is rebuilt by replaying a problem's attempts, and its clear explanations decide Easy and Mastered (dashed lines).

```mermaid
erDiagram
  problem ||--o{ attempts : "practiced in"
  problem ||--o{ mocks : "explained in"
  problem ||--o| notes : "has"
  problem ||--o| meta : "is tagged in"
  problem ||--o| boards : "is drawn on"
  problem ||--o| progress : "is scheduled by"
  attempts }o..|| progress : "replayed into"
  mocks }o..o| progress : "explanations count in"
  pattern ||--o{ problem : "groups"
  pattern ||--o| patternNotes : "has"
  stories |o--o{ rehearsals : "told in"
  card ||--o{ cardReviews : "answered in"

  problem {
    int id PK "built in, or customProblems"
    string pattern FK
    string difficulty
  }
  attempts {
    string uid PK "same on every device"
    int problemId FK
    date day
    string rating "solo, hint, solution, fail"
    int minutes
    int hints "deepest hint layer"
    string[] stuck "where you got stuck"
    string stuckNote "what exactly, in your words"
    boolean recalled "review page, recalled without code"
  }
  mocks {
    string uid PK
    int problemId FK
    string kind "full mock or explanation drill"
    string[] steps "points or steps covered"
    bool typed "typed instead of spoken"
    int clarity "self-rating"
    json feedback "AI scores"
    blob audio "stays on the device"
  }
  notes {
    int problemId PK, FK
    string idea
    string explanation "English script"
    string code
  }
  meta {
    int problemId PK, FK
    string[] companies
  }
  boards {
    string id PK "p and the problem id, or scratch"
    json doc "dsa-whiteboard document"
  }
  progress {
    int problemId PK, FK
    float stability "FSRS"
    float difficulty "FSRS"
    date due
    date fsrsDue "early checks only"
    bool explained "latest explanation clear"
  }
  pattern {
    string id PK
  }
  patternNotes {
    string patternId PK, FK
    string template
    string notes
  }
  stories {
    string id PK
    string title
    string situation
    string action
  }
  rehearsals {
    string uid PK
    string questionId "behavioral question"
    string storyId FK "optional"
    json feedback "AI scores"
    bool typed "typed instead of spoken"
  }
  card {
    string id PK
  }
  cardReviews {
    string uid PK
    string cardId FK
    string result
  }
```

`settings` is a single record. Two more tables never sync: `outbox` holds one pending change per record, and `syncState` holds the account and the sync cursor.

## Security

- **Passwords** are hashed with scrypt (N=2^15) and a random salt. A failed login for an unknown email still runs a dummy hash, so response times don't reveal which emails are registered.
- **Session tokens** are random 256-bit values. The database stores only their SHA-256 hash.
- **Password reset links** carry a random 256-bit token, also stored only as a SHA-256 hash. A link lasts an hour, only the newest one for an account works, and it works once: the token is claimed with a single `UPDATE … WHERE used_at IS NULL` in the same transaction that changes the password, so two requests sent with the same link at the same moment can't both change it. A reset signs the account out everywhere else.
- **Personal API keys** (`lcc_` + 256 random bits) are also stored only as a SHA-256 hash and shown once. They are read-only, limited to the scopes chosen when created, expire after 30 to 365 days, can be revoked, and are all revoked by a password reset. The `/api/v1` routes read only the `Authorization: Bearer` header, never the session cookie, and send no CORS headers, so a web page on another site can't use a signed-in visitor's session to read them. Each key gets 60 requests a minute; an IP sending wrong keys is blocked after 20 a minute. Responses leave out notes, transcripts, AI feedback, and the stuck note. Details in [api.md](api.md).
- **The session cookie** is `HttpOnly` and `SameSite=Lax`. In production it is also `Secure` and uses the `__Host-` prefix. Sessions last 30 days and renew when used.
- **CSRF**: writes must be `application/json`, which a cross-site browser request can't send without a CORS preflight that this API never grants. Requests from foreign `Origin`s and requests marked `Sec-Fetch-Site: cross-site` are rejected.
- **Rate limits** apply to registration, to login attempts (per IP, per IP-plus-email, and per email alone, so one account stays protected even against many IPs), to password reset requests (per IP and per email), to reports, to starting a GitHub sign-in, and to bursts of AI requests.
- **Client IP** for those limits (`clientIp` in `server/src/http.ts`): Render appends to `X-Forwarded-For` but keeps whatever the client sent, so the first address can be made up by anyone who calls the `onrender.com` URL directly. With `EDGE_PROXY_SECRET` set to the same value on the Worker and the server, the Worker sends the visitor's IP in `x-edge-client-ip` along with the secret in `x-edge-secret` (`shared/edge.ts`), and the server trusts that IP only when the secret matches. Any other request is counted by the last address, the one Render's proxy added. Without the secret, the server uses the first address, as before.
- **Sign in with GitHub** uses the OAuth 2.0 authorization code flow with PKCE (S256). The `state` and the PKCE verifier live in a short-lived `HttpOnly`, `SameSite=Lax` cookie in the browser that started the sign-in, so a callback from anywhere else does nothing. Only a verified GitHub email can create an account, and an email that is already registered is never merged automatically (that would let anyone who controls a GitHub account with your email take over yours): you sign in with your password and connect GitHub from the Account page. GitHub can't be disconnected from an account without a password, and a GitHub-only account confirms deletion by typing its email.
- **Content-Security-Policy**: the build puts the policy in a `<meta>` tag in `index.html` (`src/lib/csp.ts`), so Cloudflare and the Node server serve the same one. Scripts run only from the site itself and from Cloudflare Web Analytics, which Cloudflare adds to the pages it serves (`script-src 'self' https://static.cloudflareinsights.com`, no inline scripts, no eval). Cloudflare already serves every file of the site, so allowing its script doesn't trust anyone new. The browser can connect only to the API, the AI providers used with your own key, the whiteboard server, Sentry, and Cloudflare's analytics endpoint. This matters because your own AI key sits in localStorage, where any script on the page could read it. Styles allow `'unsafe-inline'` because React and the whiteboard set `style` attributes. `e2e/security.spec.ts` visits every page and fails on any violation.
- **Page headers** (`shared/securityHeaders.ts`, the same in `public/_headers` for Cloudflare): `frame-ancestors 'none'` and `X-Frame-Options: DENY` against clickjacking, `nosniff`, a strict referrer policy, a `Permissions-Policy` that allows only the microphone, `Cross-Origin-Opener-Policy`, and HSTS.
- **Push addresses**: the server POSTs to every reminder subscription once a day, so it accepts only the browser push services (Google's FCM, Mozilla, Apple and Windows push hosts, https on the default port; `server/src/push/endpoints.ts`). Without that, anyone could sign up and point the server at an internal service or someone else's site. A stored subscription that isn't a push service is deleted instead of called.
- **Sync limits** (`server/src/sync/limits.ts`): each account can store at most 50,000 records and 50 MB, and can sync 120 times a minute. Without them, anyone who signs up could script new record keys until the database was full. The demo data, six weeks of practice, is 113 records and about 24 KB. An upload that would take an account past a cap is rolled back with `413 storage_full`, and the changes stay on the device. An upload that doesn't make a full account bigger still goes through, so deleting large boards or notes frees space. A deleted record leaves a small marker so other devices hear about the deletion, and the marker still counts toward the record cap.
- **Other protections**: request bodies are size-limited, API responses get Hono's `secureHeaders` and `no-store`.
- **Input validation**: every synced record is checked against a per-collection zod schema, and unknown fields are dropped.

## Tech stack in detail

| Area | Choice |
| --- | --- |
| UI | React 19, TypeScript (strict), hand-written CSS with design tokens |
| Build | Vite 8, route-level code splitting, `vite-plugin-pwa` |
| i18n | Typed dictionaries without a library: the English dictionary must match the Chinese one key for key, and sentences with links use inline tags |
| Routing | React Router 8 data router (lazy routes, navigation blocking during practice and mock sessions) |
| Local storage | IndexedDB via Dexie 4, reactive reads with `useLiveQuery` |
| API | Node 24, Hono, zod validation shared with the client |
| Database | PostgreSQL through Drizzle ORM; embedded PGlite for local development and tests |
| Whiteboard | [dsa-whiteboard](https://github.com/Lego514/dsa-whiteboard), my own package in a separate repo, published on [npm](https://www.npmjs.com/package/dsa-whiteboard) with provenance from GitHub Actions: a custom editor with no drawing library (HTML elements in a CSS-transformed world, arrows and ink in SVG, pointer capture and pinch), with all geometry and editing logic as unit-tested pure functions |
| Illustrations | Drawn in code as SVG React components (the algorithm tree, the capybara and its poses, empty-state art), colored with CSS variables for both themes; the README's capybara animation is generated from the same component |
| Quality | Vitest (unit, API, and two-device sync tests), Playwright end-to-end tests against the production build and a real PostgreSQL on Chromium and iPhone WebKit, ESLint, GitHub Actions CI |
| AI | Claude Opus 5.5 through the Anthropic TypeScript SDK, JSON-schema structured output, server-side refusal fallback, per-user daily quota stored in PostgreSQL. With your own key, the browser calls Anthropic (the same SDK), OpenAI, or OpenRouter directly, using the same prompts and schemas (`shared/ai.ts`) |
| Hosting | The web app on Cloudflare Workers static assets (served from the edge, never asleep), with a small Worker proxying `/api` to the Node API on Render; Neon PostgreSQL |
| Auth | Email and password (scrypt, only hashed session tokens stored) plus Sign in with GitHub (OAuth 2.0 authorization code flow with PKCE, explicit account linking); a fake GitHub server covers the whole flow in end-to-end tests |
| Monitoring | Sentry for the React app and the Hono API: errors only (no tracing), loaded only when a DSN is set, with account info, cookies, headers, request bodies, query strings, AI inputs and outputs, and local variables kept out; source maps are uploaded at build time and not published |
| Containers | Multi-stage Dockerfile (build, then a slim runtime that runs as a non-root user with a health check) and Docker Compose with PostgreSQL; CI builds the image, starts it with Compose, and runs end-to-end tests against the container |
