# Chestlist

**A calm, warm matte minimalist Personal Finance & Life Operating System** built for Filipino students and young professionals—uniting integer-centavo PHP budgeting, Alkansya savings goals, debt reminders, and manual wallets with an energy- & cycle-aware planner, growing habit forest, 6-area life compass, PIN-locked AES-256-GCM diary, monthly photo bookshelf, reading, courses and a bucket list across **8 spaces**.

---

## Why Chestlist

Everyday life is fragmented across spreadsheets, to-do lists, habit trackers, smartwatch apps, period trackers, and camera rolls. Worse, most productivity apps ignore sleep, energy, and menstrual cycle rhythms—turning low-energy days into overdue guilt.

Chestlist brings **money, time, habits, energy/sleep/cycle rhythm, long-term goals, private reflections, and monthly photo keepsakes** into one trustworthy workspace backed by strict PostgreSQL Row-Level Security (RLS), server-side encryption, and user-confirmed Gemini AI assistance.

---

## The 8 Spaces

| Space | Sub-Tabs / Modules | Highlights |
|---|---|---|
| **Overview** | Unified Home Dashboard | Interactive 7-day Week Strip, **Sunday Reset** ritual with immutable unaccomplished task history, Energy & Cycle check-in, Top Priorities, 1-tap Habit Tree bloom, Money Pulse chart, **Chesty Companion** Stars ledger, and 1-click **Discrete Mode** (`₱••••` & neutral cycle copy). |
| **Planner** | `Today` · `Calendar` · `Habits` · `Goals` · `Meals` | Unlocked daily Checklist & 5-state Companion, color-coded Time Blocks, Hydration cups, pinned Sticky-Note Affirmation, optional Focus Timer, `.ics` timetable import, quiet Finance deadline markers, 12-month Habit Grid + 5-Stage Growing Habit Tree & Daily Forest, and 6-Area Life Compass. |
| **Energy & Cycle** | `Dashboard` · `Mood & Patterns` · `Trackers` | Sleep log + Energy Arc Scrubber (`Rest / 30% / 50% / 100%`), opt-in Menstrual Cycle phases (RA 10173 SPI-protected, non-medical), 3-tier Huawei Smartwatch sync (Gemini Vision screenshot → MacroDroid/Tasker webhook → Huawei Health Kit Cloud OAuth), and Gemini Day Coach & 14–60 day pattern insights. |
| **Finances** | `Budget` · `Savings` · `Debt & Wallet` · `Cravings` | Weekly PHP centavo (`BIGINT`) budgeting with Sunday 23:59 `Asia/Manila` cutoff, 13 customizable categories + 60+ subcategories + learned categorization rules, unified 80%/100% alerts, Alkansya savings jars with dynamic daily/weekly pace, manual wallets (`last4` max), and debt overpayment protection. |
| **Keepsakes** | `Diary 🔒` · `Bookshelf` · `Achievements` | **Server PIN-locked Diary** (scrypt PIN + 5-attempt escalating lockout + 10m sliding HttpOnly cookie + AES-256-GCM encryption + one-way mood isolation + real multilingual song discovery & synced lyric clip scrubber) alongside an unlocked **Monthly Photo Bookshelf** (up to 5 EXIF-stripped WebP photos/day via signed private Storage URLs). |
| **Library** | – | Books, pages per day, reading streak, quotes and a yearly goal. |
| **Learning** | – | Courses, modules and study time, as cards or a sortable table. |
| **Bucket list** | – | Things to do someday, with an optional savings jar and a photo when done. |

---

## Monorepo & System Architecture

```text
chestlist-v3/
├── packages/domain/   # @chestlist/domain — Pure zero-I/O TS calculators, types & shared Zod contracts (strict: true)
├── apps/api/          # @chestlist/api    — 100% Hono v4 + Zod typed RPC server (all 15 domains, /api/docs, /api/health/ready) -> dist/server.mjs
├── apps/web/          # @chestlist/web    — React 19 + Vite 8 + Tailwind v4 + TanStack Query + Hono hc<AppType> SPA
├── supabase/          # Versioned PostgreSQL 15+ migrations, strict RLS policies & SECURITY INVOKER PL/pgSQL ACID RPCs
└── tests/             # 68 unit files + 38 integration files (Hono app.request & Supertest)
```

```mermaid
flowchart TD
    User["User (Desktop 1440 / Tablet 834 / Mobile 390)"]
    SPA["@chestlist/web — React 19 + Vite 8 + Tailwind v4 + TanStack Query\n(4 Themes · Light + Warm Dark · Typed Hono hc<AppType> RPC)"]
    API["@chestlist/api — Node.js 22 100% Native Hono v4 Server (apps/api/dist/server.mjs)\n(JWT Verify · Zod · Rate Limits · Security/CSP · OpenAPI 3.1 · Scalar /api/docs)"]
    Domain["@chestlist/domain — Pure Zero-I/O TypeScript Core\nInteger Centavos · Cycle · Energy · Habits · ICS · Songs · Zod Contracts"]
    SupaAuth["Supabase Auth (Email, Google, Apple)"]
    SupaDB["Supabase PostgreSQL 15+\nStrict Per-User RLS · SECURITY INVOKER PL/pgSQL ACID RPCs"]
    SupaStore["Supabase Private Storage\n(memories · Expiring Signed URLs)"]
    Gemini["AI Providers (Groq / Google Gemini)\n(Categorize · Mood · Huawei Vision · Day Coach · Songs)"]
    Huawei["Huawei Health Kit & Google Calendar APIs"]
    Music["Music Catalog Adapters\n(iTunes · Deezer · LRCLIB · Spotify PKCE)"]

    User --> SPA
    SPA -->|"Auth / JWT"| SupaAuth
    SPA -->|"Same-Origin /api/v1/* + HttpOnly Unlock Cookie"| API
    SPA --> Domain
    API --> Domain
    API -->|"User-JWT RLS RPCs & Service Role"| SupaDB
    API -->|"Signed Upload / Read URLs"| SupaStore
    API -->|"Server-Only Secrets"| Gemini
    API -->|"AES-256-GCM Encrypted OAuth Tokens"| Huawei
    API --> Music
```

---

## Technology Stack

| Layer | Technologies | Engineering Purpose |
|---|---|---|
| **Monorepo** | `npm workspaces` (`@chestlist/domain`, `@chestlist/api`, `@chestlist/web`), Strict TypeScript (`tsconfig.strict.json`, repo-wide `strictNullChecks`) | Physical dependency boundaries between pure domain logic, backend secrets, and browser UI |
| **Frontend** | React 19, Vite 8, TypeScript, Tailwind CSS v4, **TanStack Query**, **Hono Typed RPC (`hc<AppType>`)**, `@fontsource/poppins`, Radix UI (`shadcn/ui`), `motion` v12, `lucide-react` | Responsive 8-space SPA with 4 themes in light and Warm Dark, WCAG 2.1 AA contrast tokens, PWA support, and EXIF-stripping WebP compression |
| **Domain Core** | Pure TypeScript (`packages/domain/src/*`), Zod 4 schemas, ESLint import boundary guard | 100% pure zero-I/O calculators for PHP integer centavos, weekly rollovers (`Asia/Manila`), cycle phases, habit streaks, `.ics` parsing, and shared API contracts |
| **Backend / BFF** | Node.js 22, **100% Hono v4** (`@hono/node-server`, `@hono/zod-validator`, `hono/cookie`, `hono/body-limit`), native Node HTTP SPA server, `esbuild` bundle (`apps/api/dist/server.mjs`), native CSP/CORS & proxy-aware draft-7 rate limiting, OpenAPI 3.1 (`/api/openapi.json`), Scalar (`/api/docs`) | Zero-Express same-origin BFF isolating all server-only secrets, JWT verification, ACID `/api/v1/finances` RPCs, Diary PIN & AES-256-GCM encryption, AI/Vision pipelines, OAuth bridges (Spotify PKCE, Huawei, Google Calendar), Web Push, and `/api/health/ready` |
| **Database & Storage** | Supabase PostgreSQL 15+, 36 versioned SQL migrations, `SECURITY INVOKER` PL/pgSQL ACID RPCs, Private Storage Buckets | Strict `auth.uid() = user_id` RLS on every user table, service-role-only credential tables, atomic ledger transfers & overpayment-guarded debt payments (`FOR UPDATE` locks) |
| **Quality & Ops** | Vitest 5, Supertest, ESLint 10, Prettier, GitHub Actions CI, Multi-stage Docker, Render Blueprint (`render.yaml`) | 106 test files (488 automated tests), strict core typecheck, production build gate |

---

## Security & Privacy Architecture (RA 10173 Aligned)

- **Zero Bank Logins or OTP Storage:** You add accounts manually (`last4` max) and Chestlist computes totals from real ledger records. We never ask for bank credentials, MPINs, or OTPs.
- **Defense-in-Depth Isolation:** Every `public.*` user table enforces PostgreSQL RLS alongside Hono JWT verification (`c.get('auth').userId` derived strictly from verified tokens, never trusting client `user_id` fields).
- **Server-Only Diary Security (`ADR-006`):** 4-digit Diary PINs are hashed with Node `scrypt` in service-role-only `notes_security`, protected by 5-attempt escalating lockouts (`60s` → `300s` → `900s`), 10-minute sliding `HttpOnly` unlock cookies, and server-side **AES-256-GCM** encryption (`diary_entries.body_ciphertext`).
- **One-Way Privacy & RA 10173 SPI (`ADR-020`, `ADR-021`):** Menstrual cycle and biometric sleep logs require explicit opt-in consent, encrypt notes/tokens at rest, process Huawei screenshots strictly in RAM (immediately discarded), and never leak locked Diary entries or moods back to unlocked views.
- **Media Hygiene (`ADR-017`):** Bookshelf photos are compressed client-side to WebP (`<= 500 KB`), stripped of EXIF GPS metadata, capped at 5 photos/day, and served via expiring signed URLs from a private bucket.

---

## Local Development

### Prerequisites
- **Node.js 22+** and **npm**
- A Supabase project (optional in local dev when `VITE_ENABLE_DEMO_MODE=true` is enabled for server `InMemory*Store` testing)

### Setup & Run
```bash
npm ci
cp .env.example .env.local
# Populate Supabase / Gemini / encryption keys in .env.local
npm run dev
```

The server listens on `http://localhost:3000` (serving both the Vite SPA and `/api/*` endpoints).

### Verification Commands
```bash
npm run typecheck          # Full repository TypeScript check (strictNullChecks: true)
npm run typecheck:strict   # Strict mode (strict: true) across packages/domain, apps/api, web services, tests
npm run lint               # ESLint + pure domain boundary enforcement
npm run test               # 68 unit test files (domain math, SMS parser, crypto, PIN)
npm run test:integration   # 38 integration test files (Hono app.request, Supertest, auth, PIN lockout, encryption, CORS & rate limits)
npm run build              # Production Vite SPA (dist/) + compiled Node server (apps/api/dist/server.mjs)
```

---

## Deployment (Render & Docker)

Chestlist deploys as a **single same-origin Node 22 service** (serving both the compiled API and built SPA so `HttpOnly` Diary unlock cookies work seamlessly on Safari and mobile browsers):

- **Render (Native Node or Blueprint):** Use [`render.yaml`](render.yaml) or configure Build Command `npm ci && npm run build`, Start Command `npm start`, and Health Check Path `/api/health/ready`.
- **Docker:**
  ```bash
  docker build \
    --build-arg VITE_SUPABASE_URL="https://your-project-ref.supabase.co" \
    --build-arg VITE_SUPABASE_ANON_KEY="your-supabase-anon-key" \
    -t chestlist .
  docker run -p 3000:3000 --env-file .env.production chestlist
  ```

---

## Documentation Index

Canonical specs and Architecture Decision Records live in [`docs/`](docs/):
- Product & Decisions: [`docs/PRD.md`](docs/PRD.md), [`docs/DECISIONS.md`](docs/DECISIONS.md), [`docs/ROADMAP.md`](docs/ROADMAP.md)
- Design & UX: [`DESIGN.md`](DESIGN.md), [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md), [`docs/UX_FLOWS.md`](docs/UX_FLOWS.md)
- Engineering & Security: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/API.md`](docs/API.md), [`docs/DATABASE.md`](docs/DATABASE.md), [`docs/SECURITY.md`](docs/SECURITY.md), [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md), [`docs/TESTING.md`](docs/TESTING.md)
