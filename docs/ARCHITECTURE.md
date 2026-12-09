# Architecture

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Last Updated:** 2026-12-09

---

## 1. System Overview

Chestlist is a single-repository, modular full-stack web application uniting **Personal Finance** and **Life OS** modules across three clean tiers:
1. **React 19 Single-Page Application (SPA)** with Tailwind CSS v4, **5 Stitch UI Kit Light Themes** (`Sand & Terracotta` default; Warm Dark Mode in Phase D), **Bold/ExtraBold Poppins** (`@fontsource/poppins`), **`shadcn/ui` + `Animate UI`** primitives, collapsible Left Vertical Sidebar (`5` cohesive UI Spaces) + Mobile Floating 5-Icon Capsule Dock, and Horizontal Module Sub-Tabs (`ADR-025`).
2. **Express TypeScript Server (BFF / API Layer)** serving the SPA and owning all server-only operations:
   - Google Gemini AI (expense categorization, diary mood analysis, Huawei Health screenshot Vision extraction, energy-based daily planning, 14–60 day pattern insights).
   - Diary PIN verification (Argon2id/scrypt) & AES-256-GCM field-level encryption for diary entries and sensitive cycle notes.
   - Music catalog adapter (Deezer + Spotify Search verification).
   - OTP-stripping SMS/CSV import parsing.
   - Progressive Huawei Smartwatch sync (Vision screenshot → Webhook → Huawei Health Kit Cloud REST API OAuth 2.0).
   - Signed private Supabase Storage upload/download URLs (Bookshelf photos, Exports, Calm Reset snapshots).
   - Authenticated scheduled jobs (Sunday Reset / Monday rollover, 9:00 AM PHT debt reminders, Huawei periodic pull, storage & account cleanup).
3. **Supabase Managed Platform** providing PostgreSQL 15+ with strict per-user Row-Level Security (RLS), Supabase Auth, atomic Postgres RPCs, and private Object Storage buckets (`exports`, `memories`, `vision`).

> **Current v3 Baseline vs. Target v4 Modular Architecture:**
> Today, `server.ts` serves `/api/health`, `/api/categorize-expense`, and `/api/analyze-note`, while `src/api.ts` (7,966 lines) handles Finance/Notes client-side. All hardening and Life OS modules follow the modular structure below (`ADR-012`).

---

## 2. Architecture Pattern

**Pattern:** Modular Full-Stack Monolith (React SPA + Express BFF/API + Managed Supabase Postgres/Auth/RLS/Storage)

**Reason:**
- One TypeScript language across frontend, domain math, and Express backend.
- Strict server isolation for secrets (`GEMINI_API_KEY`, `DIARY_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `HUAWEI_CLIENT_SECRET`, `HEALTH_TOKEN_ENCRYPTION_KEY`).
- Database-enforced tenant isolation via PostgreSQL RLS as defense-in-depth alongside Express JWT verification.

---

## 3. Technology Stack

| Layer | Technology | Role |
|---|---|---|
| Frontend | React `19.0.1`, Vite `8.3.0`, TypeScript, Tailwind CSS v4, `@fontsource/poppins` | Warm matte minimalist SPA, 5 Stitch Light Themes (`Sand & Terracotta` default; Dark Mode Phase D), client WebP photo compression + EXIF strip |
| UI Primitives & Motion | `shadcn/ui` (Radix UI), **`Animate UI`** (`motion` `^12.23.24`), `lucide-react` | Accessible Radix dialogs/tabs/controls, smooth gliding spring indicators, circular Stitch medallions, original SVGs (Habit Tree, Companion, Alkansya), reduced-motion safe animations |
| Backend Runtime | Node.js 22 + Express `^4.21` + `tsx` | BFF/API, middleware (`authJwt`, `notesUnlock`, `helmet`, `cors`, `express-rate-limit`), `zod` validation |
| Database & Auth | Supabase PostgreSQL 15+ (`pgcrypto`) + Supabase Auth | Strict integer centavos (`BIGINT`), per-user RLS, atomic RPCs, Email/Google/Apple Auth |
| Storage | Supabase Storage (Private Buckets: `exports`, `memories`, `vision`) | Expiring signed URLs (`15m` exports, `1h` photo display); strict `storage.objects` per-user RLS |
| AI Services | Google Gemini (`@google/genai` `^3.3`) | `gemini-3.1-flash-lite` + hedged `gemini-4-hydrogen` (fast JSON) + stronger Gemini Vision/Pro model (Huawei sleep screenshot & pattern analysis) |
| Wearable Sync | 3-Tier Adapter: Gemini Vision Screenshot → Webhook → Huawei Health Kit Cloud REST API (`health-api.cloud.huawei.com`) | Sleep duration/stages/score, resting HR, stress, steps (`ADR-018`) |
| Music Adapter | Deezer public catalog + Spotify Search API | Provider-agnostic song verification, 30s preview, optional Spotify embed |
| Email & Cron | Resend/Postmark + Railway Cron / GitHub Actions (`X-Jobs-Secret`) | Reminders, opt-in recaps, Sunday Reset / Monday rollover, cleanup |

---

## 4. Architecture Diagram

```mermaid
flowchart TD
    User["User (Desktop 1440 / Tablet 834 / Mobile 390)"]
    SPA["React 19 + Tailwind v4 SPA (5-UI Stitch Shell + Sub-Tabs)"]
    Express["Express BFF / API Server (Node 22)"]
    SupaAuth["Supabase Auth (Email, Google, Apple)"]
    SupaDB["Supabase PostgreSQL + Strict RLS"]
    SupaStore["Supabase Storage (Private: exports, memories, vision)"]
    Gemini["Google Gemini API (JSON + Vision + Pattern Coach)"]
    Huawei["Huawei Health Kit Cloud REST API (Phase F OAuth)"]
    Music["Music Adapter (Deezer + Spotify Search)"]
    Email["Transactional Email"]
    Cron["Scheduled Jobs (Sunday Reset / Rollover / Reminders / Cleanup)"]

    User --> SPA
    SPA -->|"Auth / JWT"| SupaAuth
    SPA -->|"JWT + Unlock Cookie (/api/v1/*)"| Express
    SPA -->|"Signed URL Direct Upload (WebP, EXIF-stripped)"| SupaStore
    SPA -->|"RLS-Protected Reads"| SupaDB
    Express -->|"JWT Verify & Service Role"| SupaDB
    Express -->|"Mint Signed URLs"| SupaStore
    Express -->|"Categorize / Mood / Vision / Day Coach / Patterns"| Gemini
    Express -->|"OAuth 2.0 Sleep/HR/Stress Pull"| Huawei
    Express -->|"Catalog Lookup & Verification"| Music
    Express -->|"Opt-in Reminders & Recaps"| Email
    Cron -->|"X-Jobs-Secret"| Express
```

---

## 5. Key Data Flows

### Flow A — Energy & Cycle Morning Check-In & AI Day Coach
1. User opens **Overview** or **Energy & Cycle** → logs sleep manually, uploads a **Huawei Health sleep screenshot** from Infinix Android (`POST /api/v1/energy-cycle/import-huawei-screenshot` via Gemini Vision), or views synced Huawei data (Phase D MacroDroid/Tasker webhook or Phase F Cloud OAuth).
2. User adjusts Energy slider (`Rest / 30% / 50% / 100%`); deterministic domain calculator computes baseline capacity hours incorporating Sleep + Energy + current Menstrual Cycle phase (`R-43`, `R-45`).
3. User clicks `"Suggest today's plan"` → Express calls Gemini with structured pending tasks (titles, priorities, durations), due habits, and computed capacity budget (never raw medical records).
4. Gemini returns structured JSON: recommended Top 3 Priorities, realistic time blocks, gentle habit focus, and heavy tasks to defer to stronger days.
5. User confirms or edits → atomic write updates today's `daily_plans`, `tasks`, and `time_blocks`.

### Flow B — Sunday Reset & Unaccomplished History (`R-38`, `R-39`)
1. Anytime on Sunday (or manual trigger), client fetches `GET /api/v1/reviews/sunday-reset` aggregating Mon–Sun completed & unaccomplished tasks, habit completion %, sleep/mood/energy stats, and weekly spending (`R-9`).
2. User triages each unaccomplished task (`move_next_week`, `return_inbox`, or `archive`), reviews Finance recap, and sets next week's focus.
3. `POST /api/v1/reviews/sunday-reset/complete` atomically writes an immutable `weekly_reviews` snapshot (preserving full unaccomplished history) and applies task moves; Finance week cutoff strictly finalizes at Sunday `23:59:59` → Monday `00:00 Asia/Manila` so Sunday night expenses land accurately (`ADR-014`).

### Flow C — Private Diary Unlock & AES-256-GCM Encryption (`ADR-006`)
1. User enters 4-digit PIN in **Keepsakes → Diary 🔒** → `POST /api/v1/notes/unlock` verifies Argon2id/scrypt hash in server-only `notes_security`, enforces escalating lockout (`60s/300s/900s`), and issues a 10-minute sliding HttpOnly unlock token.
2. All diary reads/writes pass through `/api/v1/notes/*`, encrypting/decrypting `body_ciphertext` server-side with `DIARY_ENCRYPTION_KEY`. Mood flows one-way only (`Energy & Cycle` → `Diary` pre-fill suggestion; `Diary` never leaks out — `ADR-021`).

### Flow D — Unlocked Bookshelf Photo Upload (Phase E — `ADR-017`)
1. User taps a calendar day in **Keepsakes → Bookshelf** and selects up to 5 photos.
2. Browser compresses each image off-main-thread (`canvas` / Web Worker) to **WebP** (`<= 1440px` main + `320px` thumb), **stripping all EXIF/GPS metadata**.
3. Client requests signed upload URLs from `POST /api/v1/bookshelf/upload-url` (server enforces `<= 5` photos/day cap & `<= 500 KB` WebP limit).
4. Client uploads directly to private Supabase Storage `memories/{user_id}/{year}/{month}/{photo_id}.webp` and commits metadata to `memory_days` + `memory_photos`.

---

## 6. Target Modular Project Structure (`ADR-012`, `ADR-025`)

```text
chestlist-v3/
├── docs/                        # 17 blueprint docs (canonical source of truth)
├── server/
│   ├── index.ts                 # Express bootstrap & graceful shutdown
│   ├── config.ts                # Zod-validated env config (fail-fast in prod)
│   ├── middleware/              # authJwt.ts, notesUnlock.ts, rateLimit.ts, securityHeaders.ts, errorHandler.ts
│   ├── routes/
│   │   ├── health.ts            # /api/health, /api/health/ready
│   │   ├── ai.ts                # /api/categorize-expense, /api/analyze-note (aliased to /api/v1/ai/*)
│   │   ├── notes.ts             # /api/v1/notes/* (PIN security + encrypted diary + weather)
│   │   ├── songs.ts             # /api/v1/songs/* (Deezer + Spotify pipeline)
│   │   ├── finances.ts          # /api/v1/transactions, /budgets, /goals, /debts, /import
│   │   ├── planner.ts           # /api/v1/planner/* (incl. .ics import), /tasks/*, /projects/*, /reviews/*
│   │   ├── habits.ts            # /api/v1/habits/*, /yearly/*
│   │   ├── energyCycle.ts       # /api/v1/energy-cycle/* (sleep, cycle, Huawei screenshot vision, day-plan, patterns)
│   │   ├── integrations.ts      # /api/v1/integrations/huawei/* (Phase F OAuth)
│   │   ├── bookshelf.ts         # /api/v1/bookshelf/* (signed upload/read URLs)
│   │   ├── exports.ts           # /api/v1/exports, /reset/calm, /me
│   │   └── jobs.ts              # /api/v1/jobs/* (X-Jobs-Secret)
│   └── services/                # gemini.ts, crypto.ts, pin.ts, musicAdapter.ts, smsParser.ts, icsParser.ts, huaweiHealth.ts, rollover.ts
├── src/
│   ├── domain/                  # 100% Pure TypeScript calculators (ZERO I/O):
│   │                            # money.ts, dates.ts, budget.ts, savings.ts, debt.ts,
│   │                            # checklist.ts, planner.ts, habits.ts, cycle.ts, energy.ts
│   ├── services/                # Modular API/Supabase clients replacing src/api.ts
│   ├── hooks/                   # useTheme, useDiscreteMode, useNotesLock, useSundayReset, useToast
│   ├── layout/                  # AppShell.tsx, VerticalSidebar.tsx, ModuleTabs.tsx, MobileCapsuleDock.tsx
│   ├── components/
│   │   ├── ui/                  # shadcn/ui (Radix) + Animate UI Stitch-styled primitives
│   │   └── ...                  # Shared charts, modals, Stitch medallions, HabitTree, DailyCompanion, Alkansya
│   ├── views/
│   │   ├── overview/            # Unified Overview Dashboard + SundayResetModal
│   │   ├── planner/             # TodayView (+ Phase D FocusTimer), CalendarView, HabitsView, GoalsView
│   │   ├── energy-cycle/        # EnergyCycleDashboard, MoodPatternsView
│   │   ├── finances/            # BudgetView, SavingsView, DebtWalletView
│   │   ├── keepsakes/           # NotesPinGate, DiaryView, EmotionalWeather, BookshelfView (Phase E)
│   │   └── auth/                # LandingView, LoginView, SignUpView
│   └── lib/                     # supabase.ts, imageCompression.ts, formatters.ts, cn.ts
├── supabase/migrations/         # Sequential SQL migrations with strict RLS
└── tests/                       # unit/, integration/, e2e/, evals/, fixtures/
```

---

## 7. Dependency Rules (Hard Boundaries)

1. **`src/domain/` MUST stay 100% pure:** zero imports from React, DOM, `fetch`, `localStorage`, `supabase`, or `server/`.
2. **`src/views/` and `src/components/` MUST NOT import `supabase` directly.**
3. **Private secrets NEVER touch `src/`** (`GEMINI_API_KEY`, `DIARY_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `HUAWEI_CLIENT_SECRET`, `HEALTH_TOKEN_ENCRYPTION_KEY`, `JOBS_SECRET`).
4. **Diary PIN verification, diary/cycle encryption, and Huawei OAuth token refresh NEVER run in the browser.**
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
