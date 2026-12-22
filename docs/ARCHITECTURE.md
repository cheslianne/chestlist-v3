# Architecture

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Last Updated:** 2026-12-22

---

## 1. System Overview

Chestlist is a single-repository `npm workspaces` full-stack monorepo (`packages/domain`, `apps/api`, `apps/web`) uniting **Personal Finance** and **Life OS** modules across three clean tiers:
1. **React 19 Single-Page Application (`apps/web`)** with Tailwind CSS v4, **TanStack Query** + end-to-end typed **Hono RPC (`hc<AppType>`)**, **4 light themes** (`Blush & Espresso` default) with Warm Dark, **Fraunces** titles with **Poppins** text, **`shadcn/ui` + `Animate UI`** primitives, collapsible Left Vertical Sidebar (`8` spaces, `ADR-064`) + Mobile Floating 5-Icon Capsule Dock, and Horizontal Module Sub-Tabs (`ADR-025`, `ADR-043`).
2. **100% Native Hono v4 TypeScript Server (`apps/api`, zero Express)** serving the built SPA on the same origin (required for `HttpOnly` Diary cookies on Render) via native Node 22 HTTP + `@hono/node-server` and owning all server-only operations:
   - **Core Ops & Docs (`apps/api/src/hono/app.ts`):** `/api/health`, `/api/health/ready`, `/api/openapi.json`, Scalar `/api/docs`, native security headers/CSP/CORS (`hono/security.ts`), Render proxy-aware RFC draft-7 rate limiting (`hono/rateLimit.ts`), and adaptive body limits (`64 KB` default, `1.5 MB` Bookshelf/ICS, `5 MB` Huawei screenshot/export JSON).
   - **All 15 Domain Routers (`apps/api/src/hono/routes/`):**
     - **Finances** (`/api/v1/finances/*` backed by `@chestlist/domain/financeContracts` + atomic PL/pgSQL RPCs).
     - **Companion, Habits, Compass/Vision, Daily Check-ins, Achievements/Cravings/Sealed Letters, Reminders** (Web Push + `X-Cron-Token`).
     - **Diary Notes** (`/api/v1/notes/*`: scrypt PIN, 5-attempt escalating lockout, 10-minute sliding `HttpOnly` cookie via `hono/cookie`, AES-256-GCM encryption).
     - **Library, Learning, Bucket list** (`/api/v1/library/*`, `/api/v1/learning/*`, `/api/v1/bucket/*` in `pursuits.ts`).
     - **Bookshelf** (`/api/v1/bookshelf/*`: WebP magic-byte verification, 5 photos/day cap, private Supabase Storage signed URLs).
     - **Planner & Google Calendar** (`/api/v1/planner/*`, `/api/v1/tasks`, `/api/v1/projects`, `/api/v1/reviews/*`, `.ics` import, Google Calendar OAuth/iCal).
     - **Energy & Cycle + Huawei Cloud** (`/api/v1/energy-cycle/*`, `/api/v1/integrations/huawei/*`: sleep/cycle/fitness, RAM-only Vision screenshot, MacroDroid/Tasker webhook, Huawei Health Kit OAuth 2.0).
     - **AI & Music Bridges** (`/api/v1/ai/*` + legacy `/api/*` aliases + `/api/spotify/*` PKCE OAuth bridge: Groq/Gemini categorization, mood analysis, song recommendations, iTunes/Deezer/LRCLIB adapters).
3. **Pure Shared Domain Package (`packages/domain`, `@chestlist/domain`)** holding 100% pure integer-centavo calculators, domain types, and Zod contracts with zero React, DOM, Supabase, or HTTP server imports (enforced by ESLint).
4. **Supabase Managed Platform** providing PostgreSQL 15+ with strict per-user Row-Level Security (RLS), Supabase Auth, `SECURITY INVOKER` atomic PL/pgSQL RPCs, and a private Object Storage bucket (`memories`).

---

## 2. Architecture Pattern

**Pattern:** Workspace-Separated Full-Stack Monolith (`packages/domain` + `apps/web` React SPA + `apps/api` 100% Hono v4 BFF + Managed Supabase Postgres/Auth/RLS/Storage, deployed as one Render service)

**Reason:**
- One TypeScript language with compile-time RPC contracts (`@chestlist/api/rpc`), repository-wide `strictNullChecks`, and shared Zod schemas (`@chestlist/domain/financeContracts`) across web, domain math, and API.
- Strict server isolation for secrets (`GEMINI_API_KEY`, `DIARY_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `HUAWEI_CLIENT_SECRET`, `HEALTH_TOKEN_ENCRYPTION_KEY`).
- Database-enforced tenant isolation via PostgreSQL RLS and `SECURITY INVOKER` PL/pgSQL RPCs as defense-in-depth alongside API JWT verification.
- Single same-origin Render deployment (`npm ci && npm run build` → `node apps/api/dist/server.mjs`) keeps `HttpOnly` Diary unlock cookies and deployment ops simple.

---

## 3. Technology Stack

| Layer | Technology | Role |
|---|---|---|
| Monorepo | `npm workspaces` (`packages/domain`, `apps/api`, `apps/web`) | Strict compile-time & ESLint boundaries with zero extra build tooling required on Render |
| Frontend (`apps/web`) | React `19`, Vite `8`, TypeScript, Tailwind CSS v4, `@tanstack/react-query`, `hono/client` (`hc<AppType>`), `@fontsource/poppins` | Warm matte minimalist SPA, typed RPC + query cache, 4 themes, client WebP photo compression + EXIF strip |
| UI Primitives & Motion | `shadcn/ui` (Radix UI), **`Animate UI`** (`motion` `^12.23.24`), `lucide-react` | Accessible Radix dialogs/tabs/controls, smooth gliding spring indicators, circular Stitch medallions, original SVGs, reduced-motion safe animations |
| Backend Runtime (`apps/api`) | Node.js 22 + **100% Hono v4** (`@hono/node-server`, `@hono/zod-validator`, `hono/cookie`, `hono/body-limit`) + `esbuild` (`apps/api/dist/server.mjs`) | Typed API routes, OpenAPI 3.1 + Scalar `/api/docs`, native Hono middleware (`auth`, `notesUnlock`, CSP/CORS `security`, draft-7 `rateLimit`, adaptive `bodyLimit`), `zod` v4 validation |
| Database & Auth | Supabase PostgreSQL 15+ (`pgcrypto`) + Supabase Auth | Strict integer centavos (`BIGINT`), per-user RLS, `SECURITY INVOKER` atomic PL/pgSQL RPCs, Email/Google Auth |
| Storage | Supabase Storage (private bucket `memories`) | Expiring signed URLs (`1h` photo display); strict `storage.objects` per-user RLS |
| AI Services | Google Gemini (`@google/genai`) + Groq fallback | Fast JSON categorization/mood/coach + Vision for Huawei sleep screenshots |
| Wearable & Calendar Sync | 3-Tier Huawei Adapter (Vision Screenshot → Webhook → OAuth) + Google Calendar OAuth / iCal | Sleep duration/stages/score, resting HR, stress, steps (`ADR-018`), external calendar sync (`ADR-029`) |
| Music Adapter | Deezer public catalog + iTunes + LRCLIB + Spotify PKCE | Provider-agnostic song verification, 30s preview, synced lyrics, optional Spotify streaming |
| Scheduling | Supabase `pg_cron` (`keep-render-awake`) + Web Push / Reminders | Render keep-awake & scheduled reminders |

---

## 4. Architecture Diagram

```mermaid
flowchart TD
    User["User (Desktop 1440 / Tablet 834 / Mobile 390)"]
    SPA["React 19 + Tailwind v4 SPA (8-space Shell + Sub-Tabs)"]
    Hono["100% Native Hono v4 BFF / API Server (Node 22)"]
    SupaAuth["Supabase Auth (Email, Google, Apple)"]
    SupaDB["Supabase PostgreSQL + Strict RLS"]
    SupaStore["Supabase Storage (Private: memories)"]
    Gemini["Groq & Google Gemini AI (JSON + Vision + Pattern Coach)"]
    Huawei["Huawei Health Kit Cloud REST API (Phase F OAuth)"]
    Music["Music Adapter (iTunes + Deezer + LRCLIB + Spotify PKCE)"]
    Email["Web Push & Reminders"]
    Cron["Scheduled Jobs (Supabase pg_cron Reminders / Keep-Awake)"]

    User --> SPA
    SPA -->|"Auth / JWT"| SupaAuth
    SPA -->|"JWT + Unlock Cookie (/api/v1/*)"| Hono
    SPA -->|"Signed URL Direct Upload (WebP, EXIF-stripped)"| SupaStore
    SPA -->|"RLS-Protected Reads"| SupaDB
    Hono -->|"JWT Verify & Service Role"| SupaDB
    Hono -->|"Mint Signed URLs"| SupaStore
    Hono -->|"Categorize / Mood / Vision / Day Coach / Patterns"| Gemini
    Hono -->|"OAuth 2.0 Sleep/HR/Stress Pull"| Huawei
    Hono -->|"Catalog Lookup & Verification"| Music
    Hono -->|"Opt-in Web Push Reminders"| Email
    Cron -->|"X-Cron-Token"| Hono
```

---

## 5. Key Data Flows

### Flow A — Energy & Cycle Morning Check-In & AI Day Coach
1. User opens **Overview** or **Energy & Cycle** → logs sleep manually, uploads a **Huawei Health sleep screenshot** from Infinix Android (`POST /api/v1/energy-cycle/import-huawei-screenshot` via Gemini Vision), or views synced Huawei data (Phase D MacroDroid/Tasker webhook or Phase F Cloud OAuth).
2. User adjusts Energy slider (`Rest / 30% / 50% / 100%`); deterministic domain calculator computes baseline capacity hours incorporating Sleep + Energy + current Menstrual Cycle phase (`R-43`, `R-45`).
3. User clicks `"Suggest today's plan"` → the API calls Groq (Gemini as backup) with structured pending tasks (titles, priorities, durations), due habits, and computed capacity budget (never raw medical records).
4. Gemini returns structured JSON: recommended Top 3 Priorities, realistic time blocks, gentle habit focus, and heavy tasks to defer to stronger days.
5. User confirms or edits → atomic write updates today's `daily_plans`, `tasks`, and `time_blocks`.

### Flow B — Sunday Reset & Unaccomplished History (`R-38`, `R-39`)
1. Anytime on Sunday (or manual trigger), client fetches `GET /api/v1/reviews/sunday-reset` aggregating Mon–Sun completed & unaccomplished tasks, habit completion %, sleep/mood/energy stats, and weekly spending (`R-9`).
2. User triages each unaccomplished task (`move_next_week`, `return_inbox`, or `archive`), reviews Finance recap, and sets next week's focus.
3. `POST /api/v1/reviews/sunday-reset/complete` atomically writes an immutable `weekly_reviews` snapshot (preserving full unaccomplished history) and applies task moves; Finance week cutoff strictly finalizes at Sunday `23:59:59` → Monday `00:00 Asia/Manila` so Sunday night expenses land accurately (`ADR-014`).

### Flow C — Private Diary Unlock & AES-256-GCM Encryption (`ADR-006`)
1. User enters 4-digit PIN in **Keepsakes → Diary 🔒** → `POST /api/v1/notes/unlock` verifies the scrypt hash in server-only `notes_security`, enforces escalating lockout (`60s/300s/900s`), and issues a 10-minute sliding HttpOnly unlock token.
2. All diary reads/writes pass through `/api/v1/notes/*`, encrypting/decrypting `body_ciphertext` server-side with `DIARY_ENCRYPTION_KEY`. Mood flows one-way only (`Energy & Cycle` → `Diary` pre-fill suggestion; `Diary` never leaks out — `ADR-021`).

### Flow D — Unlocked Bookshelf Photo Upload (Phase E — `ADR-017`)
1. User taps a calendar day in **Keepsakes → Bookshelf** and selects up to 5 photos.
2. Browser compresses each image off-main-thread (`canvas` / Web Worker) to **WebP** (`<= 1440px` main + `320px` thumb), **stripping all EXIF/GPS metadata**.
3. Client requests signed upload URLs from `POST /api/v1/bookshelf/upload-url` (server enforces `<= 5` photos/day cap & `<= 500 KB` WebP limit).
4. Client uploads directly to private Supabase Storage `memories/{user_id}/{year}/{month}/{photo_id}.webp` and commits metadata to `memory_days` + `memory_photos`.

### Flow E — Sign-In Data Load
1. `api.getSession()` → `loadUserData` starts every Supabase table read at once (accounts, transactions, goals, deposits, debts, payments, checklist) and then maps them in order; categories still resolve first so expenses map correctly. The reads used to run one section after another, adding a round trip to Sydney for each.
2. `reloadData` starts the Planner/Energy, Habits, Goals and Chesty reloads together with the finance reads. On the first load the page shows as soon as the finance reads finish; those cards say "Loading…" until their data arrives. Reloads after a save still wait for everything. During the first load only, a repeated reload of the same data shares the request already running (sign-in used to fetch each of these twice); later reloads always fetch fresh.
3. The keep-awake pg_cron job (`20261213000100`) pings `/api/health` every 10 minutes, so slow first loads come from the reads above, not from Render sleeping.
4. Google Calendar sync (`fetchGoogleCalendarSnapshot`) reads up to 6 calendars at a time and merges them in calendar order (primary first). Read one by one, 25 calendars took 6–12 s, and `/planner/dashboard` waits up to 5 s for a stale feed to refresh.

---

## 6. Modular Workspace Project Structure (`ADR-012`, `ADR-025`, `ADR-043`)

```text
chestlist-v3/
├── docs/                        # Blueprint docs (canonical source of truth)
├── packages/
│   └── domain/                  # @chestlist/domain — 100% pure TypeScript (ZERO I/O/UI/server imports)
│       └── src/                 # types.ts, financeContracts.ts (Zod), money.ts, dates.ts, budget.ts,
│                                # savings.ts, debt.ts, checklist.ts, planner.ts, habits.ts, cycle.ts, energy.ts, ...
├── apps/
│   ├── api/                     # @chestlist/api — 100% native Hono v4 BFF/API (zero Express)
│   │   ├── scripts/build.mjs    # esbuild bundler -> apps/api/dist/server.mjs (Render-safe single file)
│   │   └── src/
│   │       ├── server.ts        # Node 22 HTTP bootstrap, Vite dev middleware, graceful shutdown
│   │       ├── httpListener.ts  # Guarded request URL/Host parsing, static SPA serving (dist/), PWA headers
│   │       ├── app.ts           # Wires stores, Hono app, and @hono/node-server RequestListener adapter
│   │       ├── rpc.ts           # Type-only @chestlist/api/rpc export (AppType + Finance DTOs)
│   │       ├── config.ts        # Zod-validated env config (fail-fast in prod, explicit TRUST_PROXY)
│   │       ├── hono/
│   │       │   ├── app.ts       # Composes Hono middleware, /api/health*, /api/openapi.json, /api/docs, and all 15 routers
│   │       │   ├── security.ts  # Native CSP, HSTS, COOP, strict CORS allowlist, Scalar docs CSP
│   │       │   ├── rateLimit.ts # Trusted-proxy IPv6-/56 draft-7 rate limiters (API, AI, Diary PIN)
│   │       │   ├── middleware.ts# Bearer JWT auth, adaptive 64KB/1.5MB/5MB body limits, strict JSON parser
│   │       │   ├── notesUnlock.ts # Sliding 10-min HttpOnly Diary unlock cookie guard
│   │       │   └── routes/      # All 15 Hono routers (pursuits, finances, companion, extras, reminders, habits, compass, checkins, notes, bookshelf, spotifyAuth, huawei, planner, energyCycle, ai)
│   │       ├── middleware/      # authJwt.ts (Supabase Bearer JWT verifier)
│   │       ├── routes/          # openapi.ts (OpenAPI 3.1.0 contract builder)
│   │       └── services/        # financeStore.ts (InMemory + user-JWT Supabase RPC), gemini.ts, crypto.ts, pin.ts, ...
│   └── web/                     # @chestlist/web — React 19 + Vite 8 + Tailwind v4 SPA (builds -> root dist/)
│       ├── index.html
│       ├── vite.config.ts
│       ├── public/              # PWA icons, manifest.webmanifest, sw.js
│       └── src/
│           ├── lib/             # queryClient.ts (TanStack Query), rpc.ts (hc<AppType>), spaceRoutes.ts (paths, ADR-044), supabase.ts, ...
│           ├── services/        # finances.ts (typed Hono RPC client) + modular clients
│           ├── hooks/           # useFinances.ts (TanStack Query), useSpaceRoute.ts (URL sync, ADR-044), useTheme, useDiscreteMode, ...
│           ├── layout/          # AppShell.tsx, VerticalSidebar.tsx, ModuleTabs.tsx, MobileCapsuleDock.tsx
│           ├── components/      # shadcn/ui (Radix) + Animate UI + shared modals/SVGs
│           └── views/           # overview/, planner/, energy-cycle/, finances/, keepsakes/, library/, learning/, bucket-list/
├── supabase/migrations/         # Sequential SQL migrations with strict RLS & SECURITY INVOKER RPCs
└── tests/                       # unit/, integration/, fixtures/
```

---

## 7. Dependency Rules (Hard Boundaries)

1. **`packages/domain/src/` MUST stay 100% pure:** zero imports from React, DOM, `fetch`, `localStorage`, Supabase, Hono, or `apps/api` (enforced via ESLint `no-restricted-imports`).
2. **`apps/web` imports only types from `@chestlist/api/rpc`** — zero server runtime code enters the browser bundle.
3. **Private secrets NEVER touch `apps/web/`** (`GEMINI_API_KEY`, `DIARY_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `HUAWEI_CLIENT_SECRET`, `HEALTH_TOKEN_ENCRYPTION_KEY`).
4. **Diary PIN verification, diary/cycle encryption, and Huawei/Google OAuth token refresh NEVER run in the browser.**
5. **Images uploaded to Bookshelf or Vision Board MUST be compressed & EXIF-stripped before reaching Storage.**

---

## 8. Failure Scenarios & Expected Behavior

| Failure Scenario | Expected Behavior |
|---|---|
| **Supabase / DB unavailable** | `503 SERVICE_UNAVAILABLE`; preserve unsaved forms/drafts in UI with explicit `"Retry"`. |
| **Gemini timeout / `429` / `5xx`** | Hedged fallback (`1900ms` categorize / `3500ms` diary/coach). Never blocks manual expense save, manual daily planning, or manual sleep entry. |
| **Unreadable Huawei Sleep Screenshot** | Returns `422 UNREADABLE_SCREENSHOT` with gentle fallback pre-opening manual bedtime/wake-up fields. |
| **Huawei Health Kit OAuth token expired/revoked (Phase F)** | Server marks `health_integrations.status = 'reconnect_required'`; Energy & Cycle shows calm `"Reconnect Huawei Health"` pill while manual + screenshot input keeps working. |
| **Bookshelf photo upload fails or exceeds 5/day** | Per-photo retry without wiping already-uploaded thumbnails; clear inline message when 5-photo daily limit is reached. |
| **Diary 10-min unlock timeout** | Server returns `423 NOTES_LOCKED`; UI immediately clears decrypted diary state and renders `NotesPinGate`. |
