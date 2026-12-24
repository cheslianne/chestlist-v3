# API Contracts

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Last Updated:** 2026-12-22

Single source of truth for Chestlist's 100% native Hono v4 HTTP endpoints and atomic database operations.

---

## 1. Conventions & Response Envelopes

- **Paths:** Legacy `/api/*` (`/api/health`, `/api/categorize-expense`, `/api/analyze-note`, `/api/recommend-songs`, etc.) stays aliased for backward compatibility; all versioned endpoints live under `/api/v1/*`.
- **Auth:** `Authorization: Bearer <supabase_access_token>` required on every protected endpoint (`c.get('auth').userId` derived strictly from verified JWT).
- **Diary Unlock:** `/api/v1/notes/*` diary content routes also require a valid 10-min sliding `HttpOnly` unlock cookie (`chestlist_notes_unlock`).
- **Idempotency:** Money-mutating `POST` routes require/honor `Idempotency-Key: <uuid>`.
- **Money & Dates:** Integer centavos (`number`); UTC ISO-8601 timestamps; `YYYY-MM-DD` local calendar dates.

**Unified `/api/v1/*` Envelope:**
```json
{ "data": {}, "error": null }
```
```json
{ "data": null, "error": { "code": "ERROR_CODE", "message": "Safe user message", "details": {} } }
```

---

## 2. Live 100% Native Hono v4 Endpoints (`apps/api/src/hono/`)

- **`GET /api/health`** (Public, Hono): `{ ok, runtime: "hono", geminiConfigured, supabaseServerConfigured, huaweiOAuthConfigured, model, fallbackModel }`
- **`GET /api/health/ready`** (Public, Hono): Verifies authenticated 2xx Supabase PostgREST reachability and required production encryption configuration (`200 ready` / `503 degraded`).
- **`GET /api/openapi.json`** & **`GET /api/docs`** (Public, Hono): OpenAPI 3.1.0 machine-readable contract and interactive Scalar API Explorer.
- **`/api/v1/finances/*`** (JWT, Hono + Zod + Typed RPC `hc<AppType>`): `GET /snapshot`, `POST /accounts`, `POST /accounts/:id/balance` (`adjust_account_balance_atomic`), `POST /transactions`, `DELETE /transactions/:id`, `PUT /budget`, `POST /goals`, `POST /goals/:id/deposits` (`record_goal_deposit_atomic`), `POST /goals/:id/withdrawals` (`record_goal_withdrawal_atomic`, `422 INSUFFICIENT_SAVINGS`, ADR-062), `POST /debts`, `POST /debts/:id/payments` (`record_debt_payment_atomic` enforcing `R-17`).
- **`/api/v1/companion/*`**, **`/api/v1/habits/*`**, **`/api/v1/compass/*` & `/api/v1/vision/:year`**, **`/api/v1/checkins/*`**, **`/api/v1/achievements/*` & `/api/v1/cravings/*` & `/api/v1/letters/:year`**, and **`/api/v1/reminders/*`** (Hono v4 + Zod + Typed RPC `hc<AppType>`): Migrated in Phase 2B with `X-Cron-Token` protection on `POST /api/v1/reminders/run`.
- **`/api/v1/notes/*`**, **`/api/v1/bookshelf/*`**, **`/api/v1/planner/*` & `/api/v1/tasks` & `/api/v1/projects` & `/api/v1/reviews/*`**, **`/api/v1/energy-cycle/*`**, **`/api/v1/integrations/huawei/*`**, **`/api/v1/integrations/google-calendar/callback`**, **`/api/spotify/*` & `/spotify-callback`**, and **`/api/v1/ai/*`** (Hono v4): Migrated in Phase 2C with native Hono security/CSP/CORS, trusted-proxy draft-7 rate limiting (with `/api/spotify/*` mounted ahead of and explicitly excluded from the global API limiter so PKCE handoff polling never exhausts API quota), sliding `HttpOnly` Diary unlock cookies, adaptive `64 KB / 1.5 MB / 5 MB` body limits, and zero Express dependency.
- **`POST /api/categorize-expense`**, **`POST /api/analyze-note`**, **`POST /api/recommend-songs`**, **`GET /api/trending-songs`**, **`GET /api/search-songs`**, **`GET /api/song-lyrics`**, **`GET /api/song-preview`** (Hono v4, mounted at both `/api/*` and `/api/v1/ai/*`): Groq-first / Gemini-backup AI classification, diary mood analysis, and multilingual live song discovery with Web-standard `AbortSignal` disconnect cancellation.

---

## 3. Target Hardened Endpoints (`/api/v1/*`)

### 3.1 Overview & Sunday Reset (`R-38`, `R-39`)
| Method & Path | Auth | Purpose |
|---|---|---|
| `GET /api/v1/overview` | JWT | Unified Life + Money snapshot (today's Energy & Cycle summary honoring `discrete_mode`, Top 3 Priorities, Checklist Mascot, Habit Tree bloom, Financial Health `R-36`, Sunday Reset banner, active debt reminders) |
| `GET /api/v1/reviews/sunday-reset?week=YYYY-MM-DD` | JWT | Aggregates ending week's completed vs. **unaccomplished tasks**, habit %, sleep/energy/mood stats, and weekly Finance spend/balance (`R-9`) |
| `POST /api/v1/reviews/sunday-reset/complete` | JWT | Saves immutable `weekly_reviews` snapshot (preserving unaccomplished items & dispositions) and applies task moves; Finance cutoff finalizes at Sunday `23:59:59 Asia/Manila` (`ADR-014`) |
| `GET /api/v1/reviews/weekly` | JWT | Paginated history of past weekly resets & unaccomplished archives |

### 3.2 Energy & Cycle: Sleep, Energy, Cycle, Huawei & AI Coach (`ADR-018`)
| Method & Path | Auth | Purpose |
|---|---|---|
| `GET /api/v1/energy-cycle/dashboard?date=YYYY-MM-DD` | JWT | Unified Energy & Cycle dashboard payload: today's sleep/energy/mood/weather, computed cycle day & phase (`Menstrual`/`Follicular`/`Ovulatory`/`Luteal`), predicted next period, capacity minutes, latest AI plan, `moodsByDate` (check-in mood labels by date, last 30 days; ADR-057) |
| `PUT /api/v1/energy-cycle/daily/:date` | JWT | Upserts daily sleep, bedtime/wake-up, energy (`rest`/`30`/`50`/`100`), mood, and weather |
| `GET/PUT /api/v1/energy-cycle/cycle/settings` | JWT | Opt-in toggle, cycle length (`20–45`), period length (`2–10`), explicit RA 10173 consent timestamp |
| `GET/POST/DELETE /api/v1/energy-cycle/cycle/logs` | JWT | Log period start/end dates & optional AES-256-GCM encrypted notes; returns computed calendar phase map |
| `POST /api/v1/energy-cycle/import-huawei-screenshot` | JWT (`10/min`) | Accepts compressed screenshot (`<= 3MB`, JPEG/PNG/WebP) from Huawei Health on Infinix Android; **Gemini Vision** extracts sleep duration, deep/light/REM stages, bedtime/wake-up, and sleep score as a user-confirmed proposal (image discarded immediately, never stored) |
| `POST /api/v1/energy-cycle/day-plan` | JWT (`15/min`, daily cap) | Deterministic capacity math + Gemini suggests Top 3 Priorities, realistic time blocks, gentle habit focus, and tasks to slide to stronger days |
| `POST /api/v1/energy-cycle/patterns` | JWT (`5/day`) | Analyzes 14–60 days of sleep + cycle + energy + mood + habits + planned-vs-actual time to surface non-medical personal patterns |
| `POST /api/v1/energy-cycle/health-sync` | Personal Sync Token *(Phase D)* | Webhook for MacroDroid/Tasker automated daily sleep push from Infinix Android |
| `GET /api/v1/integrations/huawei/auth-url` & `GET .../callback` & `POST .../sync` & `DELETE .../disconnect` | JWT *(Phase F)* | Official Huawei Health Kit Cloud REST API OAuth 2.0 flow (Developer Sandbox/Personal Mode first); encrypted refresh token in `health_integrations` |

**Example — `POST /api/v1/energy-cycle/day-plan` Response:**
```json
{
  "data": {
    "date": "2026-12-09",
    "recommendedCapacityMinutes": 90,
    "energyContext": "Low energy (30%) · 5.5h sleep · Menstrual Day 2",
    "summary": "Keep today gentle — focus on one essential win and rest without guilt.",
    "suggestedTop3TaskIds": ["uuid-1", "uuid-2"],
    "suggestedDeferrals": [
      { "taskId": "uuid-5", "suggestedDate": "2026-12-11", "reason": "Higher-energy Follicular day" }
    ],
    "suggestedBlocks": [
      { "title": "Review capstone notes", "startMinute": 600, "endMinute": 660, "priority": "high" }
    ]
  },
  "error": null
}
```

### 3.3 Planner, Tasks, Projects & Focus (`ADR-015`, `ADR-022`)
| Method & Path | Auth | Purpose |
|---|---|---|
| `GET /api/v1/planner/dashboard?date=YYYY-MM-DD` | JWT | Today's progress, Top 3, overdue/inbox counts, active projects, weekly report |
| `GET/PUT /api/v1/planner/daily/:date` | JWT | Daily plan (affirmation, hydration cups, notes, EOD win/gratitude/tomorrow) + time blocks |
| `POST/PATCH/DELETE /api/v1/planner/time-blocks/:id?` | JWT | CRUD for color-coded custom time blocks |
| `GET /api/v1/planner/weekly?week=YYYY-MM-DD` & `GET /api/v1/planner/monthly?month=YYYY-MM` | JWT | Weekly 4-priority view & Monthly calendar + upcoming events (plus optional read-only Debt/Savings deadline markers when `show_finance_on_calendar = true`) |
| `POST /api/v1/planner/import-ics` | JWT *(Phase D)* | Parses uploaded `.ics` timetable (`<= 1MB`, `text/calendar`) into previewed recurring/dated time blocks for user confirmation |
| `GET/POST/PATCH/DELETE /api/v1/tasks/:id?` | JWT | Task/Checklist CRUD (`Today`/`Yesterday`/`Overdue`/`Inbox`), Top 3 flag, priority, status + Mascot progress (`R-27`, `R-28`) |
| `GET/POST/PATCH/DELETE /api/v1/projects/:id?` | JWT | Project Manager CRUD with computed task progress & days remaining |
| `POST/PATCH /api/v1/planner/focus-sessions` & `GET /api/v1/planner/reflect?date=` | JWT *(Phase D)* | Live Focus Timer sessions + Planned vs. Actual reflection variance |

### 3.4 Habits & Compass
| Method & Path | Auth | Purpose |
|---|---|---|
| `GET/POST/PATCH/DELETE /api/v1/habits/:id?` | JWT | Habit CRUD (`daily`/`weekly`/`monthly`/`yearly`, weekly goal streak target, archive) |
| `PUT /api/v1/habits/:id/tick` | JWT | One-click tick/untick + optional `durationMinutes`; returns recalculated streak, daily %, and 5-stage Tree level (`R-40`, `R-41`) |
| `GET /api/v1/habits/monthly?year=YYYY&month=MM` & `GET /api/v1/habits/yearly/:year` | JWT | Monthly grid + Daily Forest + Weekly bars + Monthly Learning; Yearly 12-month trees & Year in Numbers (`R-42`) |
| `GET/POST/PATCH/DELETE /api/v1/compass/items/:id?` | JWT | 6-Area Life Compass Board/Table CRUD |
| `GET/POST/PATCH/DELETE /api/v1/compass/goals/:id?` | JWT | Goals & Sub-Goals CRUD + 6-Area progress + Year donut |
| `GET/PUT /api/v1/vision/:year` & `POST /api/v1/vision/upload-url` | JWT | Word of the Year, Vision Board checklists, and signed WebP upload URLs |

### 3.5 Finances, Private Diary & Bookshelf
- **Finances:** `POST /api/v1/accounts/:id/balance`, `GET/POST/PATCH/DELETE /api/v1/transactions`, `POST /api/v1/import/parse`, `POST /api/v1/import/confirm`, `POST /api/v1/import/csv`, `GET/PUT /api/v1/budgets/current`, `GET /api/v1/budgets/weeks`, `POST /api/v1/goals/:id/deposits`, `POST /api/v1/debts/:id/payments`.
- **Diary (PIN-Locked — `ADR-006`):** `GET /api/v1/notes/security/status`, `POST /api/v1/notes/pin`, `POST /api/v1/notes/unlock`, `POST /api/v1/notes/lock`, `POST /api/v1/notes/pin/reset`, `GET/POST/PATCH/DELETE /api/v1/notes/:id?`, `GET /api/v1/notes/mood-weather`, `POST /api/v1/notes/:id/songs/suggest`, `POST /api/v1/notes/:id/songs/select`, `POST /api/v1/songs/feedback`, `GET /api/v1/songs/search`.
- **Bookshelf (Unlocked — Phase E, `ADR-017`):**
  - `GET /api/v1/bookshelf/years` — Returns yearly shelves of monthly books (`memory_books` + day/photo counts).
  - `GET/PUT /api/v1/bookshelf/books/:year/:month` — Monthly book metadata (title, spine color/style, favorite quote) + calendar days with short-lived signed thumbnail URLs.
  - `PUT /api/v1/bookshelf/days/:date` — Updates frame style (`instant_print`/`postage_stamp`/`clean_minimal`), accent color, sticker, caption.
  - `DELETE /api/v1/bookshelf/days/:date` — Deletes the day memory card, all attached `memory_photos` rows for that date, and their underlying Supabase Storage objects.
  - `POST /api/v1/bookshelf/upload-url` & `POST /api/v1/bookshelf/photos` — Validates daily photo count (`< 5` enforced `R-47`), MIME (`image/webp`), WebP magic bytes, and size (`<= 500 KB`), returning signed Supabase Storage upload URLs and committing photo metadata.
  - `DELETE /api/v1/bookshelf/photos/:id` — Removes photo row and deletes underlying Supabase Storage objects.
- **Tier 3 Direct Huawei Health Kit Cloud OAuth (Phase F — `ADR-018`, `ADR-020`):**
  - `POST /api/v1/energy-cycle/import-huawei-json` — Bulk-imports daily steps, sleep (stages, bedtime, wake-up), resting HR, stress, and recorded workouts (up to 400 days / 2,000 workouts). Preferred body: `{ exportData: <chestlist-huawei-summary v1> }`, built in the browser from the password-protected Huawei "Request your data" ZIP so raw files never leave the device (`ADR-027`). Also accepts one raw export JSON file or a hand-made daily array. Re-imports are idempotent (days upsert by date, workouts by `external_id`). Returns `{ importedCount, activitiesImported, earliestDate, latestDate, dates }`.
  - **Google Calendar (read-only, `ADR-028`):** `GET /api/v1/planner/google-calendar` → `{ connected, calendarName, lastSyncedAt, lastError, eventCount }`; `PUT` `{ url }` checks and saves a secret iCal link (only `https://calendar.google.com/calendar/ical/…/basic.ics`, else `400 INVALID_URL`); `POST …/google-calendar/sync` refreshes now; `DELETE` disconnects. `GET /api/v1/planner/dashboard` adds `googleCalendar` and `googleEvents` (the viewed month ± 7 days), refreshing first when the feed is over 30 minutes old.
  - **Google sign-in (`ADR-029`):** `GET /api/v1/planner/google-calendar/auth-url` → `{ authUrl }` (`400 GOOGLE_CALENDAR_NOT_CONFIGURED` without server credentials). Google returns the browser to `GET /api/v1/integrations/google-calendar/callback`, which redirects to `/?calendar=connected|cancelled|expired|missing_access|error`. Status now also has `method` (`api` | `ical` | `null`), `apiConfigured`, `needsReconnect` and `calendars[] { name, color }`; each Google event may carry `calendarName`, `color` and `kind` (`event` | `birthday`).
  - `GET /api/v1/energy-cycle/fitness` — Walking streak (`ADR-027`): `{ settings: { dailyStepGoal }, streak: { currentStreak, bestStreak, todaySteps, todayDone, streakAtRisk, lastActiveDate, last7Days }, recentActivities }`. Always measured against today in `Asia/Manila`. Also embedded as `fitness` in `GET /api/v1/energy-cycle/dashboard` (`null` if it fails to load).
  - Fitness payloads also include `nextMilestone` and `newRewards` (walking-streak Chesty Stars: 7 → 20 ★, 30 → 60 ★, 100 → 150 ★, once per streak run).
  - `PUT /api/v1/energy-cycle/fitness/settings` — `{ dailyStepGoal }` (integer `1000..50000`, else `400 INVALID_STEP_GOAL`); returns the recomputed fitness payload.
  - `GET /api/v1/integrations/huawei/status` — Returns `{ oauthConfigured, status, scopes, lastSyncedAt, redirectUri }` without exposing any tokens.
  - `GET /api/v1/integrations/huawei/auth-url` — Generates an HMAC-SHA256 CSRF-signed OAuth 2.0 authorization URL with minimal read-only Health Kit scopes.
  - `GET /api/v1/integrations/huawei/callback` — Verifies CSRF `state`, exchanges `code`, encrypts tokens with AES-256-GCM (`HEALTH_TOKEN_ENCRYPTION_KEY`) in service-role-only `health_integrations`, and redirects to `/?huawei=connected`.
  - `POST /api/v1/integrations/huawei/sync` — Body `{ date?, days? (1–7), auto? }`. Without `days` it catches up from the last sync (first sync: from the newest day already stored, e.g. an export import), covering at least 3 and at most 30 days, but never earlier than the moment she connected (`health_integrations.created_at`), because Huawei answers 403 for earlier times (ADR-068). A fuller step count already stored for the connection day is kept. Also pulls recorded workouts from `GET /healthkit/v2/activityRecords` (scope `activityrecord.read`) into `fitness_activities` (`source: 'huawei_api'`, `external_id: hk:<id>`), skipping workouts that start within 2 minutes of one already stored; if that permission is missing, steps still sync. Auto-refreshes expired tokens, queries Health Service Kit `sampleSet:polymerize` once per day for steps only, parses them with the export reader's rules (`parseHuaweiCloudSamples`), and bulk-upserts `daily_energy_logs` (`source: 'huawei_api'`). `auto: true` is skipped when the last sync was under 15 minutes ago. Returns `{ synced, skipped, syncedDates, logDate }`; a Huawei 401 marks the connection `reconnect_required`. The browser calls it automatically on sign-in and when the tab becomes visible.
  - **Movement (ADR-047, ADR-068):** each optional: `sampleSet:dailyPolymerize` (`com.huawei.daily_activity_summary`: totals and goals) and `polymerize` (distance, calories) into `daily_movement`, from the first full day after connecting. The sync response adds `movementDaysSynced`.
  - `GET /api/v1/integrations/huawei/movement?date=YYYY-MM-DD` — Returns `{ date, day, rings, today: { walkingKm, runningKm }, year }` (year = Wrapped totals: steps, km, walking/running km, goal days, best step day, longest walk).
  - `DELETE /api/v1/integrations/huawei/disconnect` — Immediately wipes encrypted tokens and sets status to `disconnected`.
- **Watch data through Intervals.icu (ADR-069):** `GET /api/v1/integrations/intervals/status` returns `{ connected, lastSyncedAt }`. `POST /api/v1/integrations/intervals/sync` with `{ auto? }` re-reads the last 30 days (back to the newest day with steps after a longer break, at most a year) and returns `{ skipped, daysUpdated, workoutsAdded }`. `auto` waits 15 minutes between syncs. Errors: `INTERVALS_NOT_CONNECTED`, `INTERVALS_KEY_REFUSED`, `INTERVALS_SYNC_ERROR`.
- **Chesty Companion & Append-Only Stars Ledger (Phase F — `R-32`–`R-34`):**
  - `GET /api/v1/companion` — Returns Chesty profile, computed spendable & lifetime Stars from `reward_events`, 5-stage evolution progress, unlocked items, catalog, and recent ledger events.
  - `POST /api/v1/companion/checkin` — Idempotent daily calm check-in (`+5 ★` once per Manila day) + streak update.
  - `POST /api/v1/companion/reward` — Idempotent milestone Stars (`habit_bloom`, `sunday_reset`, `savings_deposit`).
  - `PATCH /api/v1/companion/profile` — Renames Chesty (`1..32` chars) or equips owned Closet items (`403 CLOSET_ITEM_LOCKED` otherwise).
  - `POST /api/v1/companion/closet/:itemId/unlock` — Verifies balance (`409 INSUFFICIENT_STARS`), appends negative `closet_unlock` ledger row, unlocks item, and auto-equips it.
- **Data Ownership *(planned, not built)*:** server-side `/api/v1/exports`, `/api/v1/reset/calm` and `DELETE /api/v1/me`. Today the JSON export runs in the app. The planned `/api/v1/jobs/*` routes were dropped; the only cron route is `POST /api/v1/reminders/run` (`X-Cron-Token`).

## Daily check-ins (ADR-030)
- `GET /api/v1/checkins/day?date=YYYY-MM-DD` → `{ checkin, auto: { sleepMinutes, deepSleepMinutes, steps }, streak: { current, best } }`
- `PUT /api/v1/checkins/day` body `{ date?, part: 'morning'|'night'|'edit', sleepQuality?, energy?, priorities?[≤3], emotions?[≤3 of the 11 mood keys: excited, happy, sad, stressed, nervous, annoyed, bored, tired, productive, unwell, normal], criedCount?, positive?, song?, waterGlasses?, screenTimeMinutes?, habits?, bookTitle?, moments? }` → same as GET plus `starsAwarded`. `400 INVALID_CHECKIN` for unknown/too many emotions, out-of-range values or a future date.
- `GET /api/v1/checkins/year?year=YYYY` → `{ year, days: CheckinGridDay[] }` (no free text).

## Focus labels, Achievements, Cravings (ADR-031)
- `POST /api/v1/planner/focus-sessions` accepts `category: 'studies'|'work'|'learning'|null`.
- `GET /api/v1/checkins/year` days include `focus: { studies, work, learning }` minutes and water from the Hydration Tracker.
- `GET|POST /api/v1/achievements`, `PUT|DELETE /api/v1/achievements/:id` — body `{ title, kind, achievedOn, proofUrl?, note? }`; `400 INVALID_PROOF_URL` unless https.
- `GET /api/v1/cravings?year=` → `{ cravings, totals }`; `POST /api/v1/cravings` `{ item, price }`; `PUT /api/v1/cravings/:id/decision` `{ status: 'waiting'|'bought'|'resisted' }`; `DELETE /api/v1/cravings/:id`.

## Letter to future me (ADR-032)
- `GET /api/v1/letters/:year` → `{ year, written, writtenOn, opensOn, isOpen, body, wordCount }`; `body` is `null` until `opensOn` (December 1).
- `PUT /api/v1/letters/:year` `{ body }` (1–5000 chars) seals/replaces the letter; `409 LETTER_LOCKED` outside the writing window or once open.

## Reminders (ADR-039)

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/api/v1/reminders` | JWT | `{ settings, devices, publicKey }` |
| PUT | `/api/v1/reminders/settings` | JWT | Saves normalized settings |
| POST | `/api/v1/reminders/subscribe` | JWT | `{ endpoint, keys: { p256dh, auth }, deviceLabel? }` |
| POST | `/api/v1/reminders/unsubscribe` | JWT | `{ endpoint }` |
| POST | `/api/v1/reminders/test` | JWT | Sends a test to the user's devices |
| POST | `/api/v1/reminders/run` | `X-Cron-Token` | Called by pg_cron every 5 minutes |

### Vision board photo (ADR-051)
- `POST /api/v1/vision/:year/photo/upload-url` — body `{ mimeType: 'image/webp', byteSize (≤ 524288), width, height }` → `{ storageKey, mode, uploadUrl }` (private signed upload link into `memories/<user_id>/vision/`).
- `PUT /api/v1/vision/:year/photo` — body `{ storageKey }` → `{ visionYear }` with `boardPhotoUrl` (1-hour signed link). 403 for a key outside her folder or year; 409 if the upload didn't finish.
- `POST /api/v1/finances/debts` accepts optional `installmentCount` (integer 1–120); debt DTOs include `installmentCount` (ADR-053).

### Achievement proof photos (ADR-063)
- `POST /api/v1/achievements/:id/photo/upload-url` `{ mimeType: 'image/webp', byteSize }` → `{ storageKey, mode, uploadUrl }` (WebP, at most 500 KB).
- `PUT /api/v1/achievements/:id/photo` `{ storageKey }` points the achievement at the uploaded photo (key must be in her own folder for that achievement); `DELETE /api/v1/achievements/:id/photo` removes it. Achievements carry `proofPhotoUrl`, a one-hour private link.

### Meals and groceries (ADR-063)
- `GET /api/v1/planner/meals?date=YYYY-MM-DD` → `{ weekStart, meals: PlannedMeal[], groceries: GroceryItem[] }` for the Monday–Sunday week of `date`.
- `PUT /api/v1/planner/meals` `{ date, slot: 'breakfast'|'lunch'|'merienda'|'dinner'|'midnight_snack', title }` sets that slot's plan; an empty title clears it.
- `POST /api/v1/planner/groceries` `{ name, priceCentavos? }` · `PATCH /api/v1/planner/groceries/:id` `{ name?, priceCentavos?, bought? }` · `DELETE /api/v1/planner/groceries/:id` · `POST /api/v1/planner/groceries/clear-bought`.

### Projects serve goals (ADR-063)
- `POST /api/v1/projects` and `PATCH /api/v1/projects/:id` accept `goalId` (uuid or null). Projects carry `goalId`. 400 `INVALID_PROJECT_GOAL` when the goal isn't hers.

### Receipt scan (ADR-063)
- `POST /api/v1/planner/groceries/scan-receipt` `{ imageBase64 }` (JPEG, PNG or WebP, at most 3 MB) → `{ scan: { store, date, items: [{ name, priceCentavos }], totalCentavos } }`. Counts toward the daily AI limit. 400 not an image · 413 too large · 422 not a readable receipt · 503 no reader configured. Logs nothing and stores nothing.

### Library, Learning and Bucket list (ADR-064)
- `GET /api/v1/library/search?q=` (2–100 characters, `ADR-065`) → `{ results: [{ key, title, author, year, totalPages, coverId, genres }] }`, up to 10 from Open Library and Hardcover (`ADR-066`), also with `hardcoverId` and `coverUrl`. `503 BOOK_SEARCH_UNAVAILABLE` when neither can answer.
- `GET /api/v1/library/books/:id/description` (`ADR-065`) → `{ description: string | null, source: "Open Library" | "Hardcover" | null }`, plain text up to 1,200 characters; null for books typed in by hand. Same `503`.
- `GET /api/v1/library?year=` → `{ year, books, quotes, logs, goalBooks }`. `POST /api/v1/library/books` `{ title, author?, totalPages?, status?, genres?, coverId?, workKey? }` · `PATCH|DELETE /api/v1/library/books/:id` (also `rating`, `review`) · `POST /api/v1/library/books/:id/page` `{ page, date? }` (moves the bookmark and logs the pages for that day) · `POST /api/v1/library/quotes` `{ bookId, quote, page? }` · `DELETE /api/v1/library/quotes/:id` · `PUT /api/v1/library/goal` `{ year, targetBooks | null }`.
- `GET|POST /api/v1/learning/courses` (`{ title, platform?, url? (https), status?, targetDate?, modules?: string[] }`) · `PATCH|DELETE /api/v1/learning/courses/:id` · `POST /api/v1/learning/courses/:id/modules` `{ title }` · `POST /api/v1/learning/courses/:id/log` `{ minutes, date? }` · `PATCH|DELETE /api/v1/learning/modules/:id` `{ title?, done? }`.
- `GET|POST /api/v1/bucket` (`{ title, category?, targetYear?, costCentavos?, savingsGoalId?, note? }`) · `PATCH|DELETE /api/v1/bucket/:id` · `POST /api/v1/bucket/:id/photo/upload-url` `{ mimeType: 'image/webp', byteSize }` · `PUT /api/v1/bucket/:id/photo` `{ storageKey }` · `DELETE /api/v1/bucket/:id/photo`.

### Planner routines (ADR-056)
- `GET /api/v1/planner/routines?date=YYYY-MM-DD` → `{ routines: Routine[] }` (seeds empty Morning and Night on first call).
- `POST /api/v1/planner/routines` `{ name, icon }` · `PATCH /api/v1/planner/routines/:id` `{ name?, icon? }` · `DELETE /api/v1/planner/routines/:id`.
- `POST /api/v1/planner/routines/:id/items` `{ title }` · `PATCH|DELETE /api/v1/planner/routine-items/:id`.
- `PUT /api/v1/planner/routine-items/:id/check` `{ date, done }`.

**Daily AI limit (ADR-059):** routes that call the model return `429` with `error.code = "AI_DAILY_LIMIT"` once the signed-in account has used 100 AI helps that Manila day.
