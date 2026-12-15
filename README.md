# Chestlist

**A calm, warm matte minimalist Personal Finance & Life Operating System** built for Filipino students and young professionals—uniting integer-centavo PHP budgeting, Alkansya savings goals, debt reminders, and manual wallets with an energy- & cycle-aware planner, growing habit forest, 6-area life compass, PIN-locked AES-256-GCM diary, and monthly photo bookshelf across **5 cohesive UI spaces**.

---

## Why Chestlist

Everyday life is fragmented across spreadsheets, to-do lists, habit trackers, smartwatch apps, period trackers, and camera rolls. Worse, most productivity apps ignore sleep, energy, and menstrual cycle rhythms—turning low-energy days into overdue guilt.

Chestlist brings **money, time, habits, energy/sleep/cycle rhythm, long-term goals, private reflections, and monthly photo keepsakes** into one trustworthy workspace backed by strict PostgreSQL Row-Level Security (RLS), server-side encryption, and user-confirmed Gemini AI assistance.

---

## The 5 Cohesive UI Spaces

| Space | Sub-Tabs / Modules | Highlights |
|---|---|---|
| **Overview** | Unified Home Dashboard | Interactive 7-day Week Strip, **Sunday Reset** ritual with immutable unaccomplished task history, Energy & Cycle check-in, Top Priorities, 1-tap Habit Tree bloom, Money Pulse chart, **Chesty Companion** Stars ledger, and 1-click **Discrete Mode** (`₱••••` & neutral cycle copy). |
| **Planner** | `Today` · `Calendar` · `Habits` · `Goals` | Unlocked daily Checklist & 5-state Companion, color-coded Time Blocks, Hydration cups, pinned Sticky-Note Affirmation, optional Focus Timer, `.ics` timetable import, quiet Finance deadline markers, 12-month Habit Grid + 5-Stage Growing Habit Tree & Daily Forest, and 6-Area Life Compass. |
| **Energy & Cycle** | `Dashboard` · `Mood & Patterns` | Sleep log + Energy Arc Scrubber (`Rest / 30% / 50% / 100%`), opt-in Menstrual Cycle phases (RA 10173 SPI-protected, non-medical), 3-tier Huawei Smartwatch sync (Gemini Vision screenshot → MacroDroid/Tasker webhook → Huawei Health Kit Cloud OAuth), and Gemini Day Coach & 14–60 day pattern insights. |
| **Finances** | `Budget` · `Savings` · `Debt & Wallet` | Weekly PHP centavo (`BIGINT`) budgeting with Sunday 23:59 `Asia/Manila` cutoff, 13 customizable categories + 60+ subcategories + learned categorization rules, unified 80%/100% alerts, Alkansya savings jars with dynamic daily/weekly pace, manual wallets (`last4` max), and debt overpayment protection. |
| **Keepsakes** | `Diary 🔒` · `Bookshelf` | **Server PIN-locked Diary** (scrypt PIN + 5-attempt escalating lockout + 10m sliding HttpOnly cookie + AES-256-GCM encryption + one-way mood isolation + real multilingual song discovery & synced lyric clip scrubber) alongside an unlocked **Monthly Photo Bookshelf** (up to 5 EXIF-stripped WebP photos/day via signed private Storage URLs). |

---

## System Architecture

```mermaid
flowchart TD
    User["User (Desktop 1440 / Tablet 834 / Mobile 390)"]
    SPA["React 19 + Vite 8 + Tailwind v4 SPA\n(5 Stitch Themes · Light + Warm Dark · Bold Poppins)"]
    API["Node.js 22 Compiled TypeScript BFF / API\n(JWT Verify · Zod · Rate Limits · Helmet CSP · OpenAPI)"]
    Domain["Pure Zero-I/O Domain Engine (src/domain/*)\nInteger Centavos · Cycle · Energy · Habits · ICS · Songs"]
    SupaAuth["Supabase Auth (Email, Google, Apple)"]
    SupaDB["Supabase PostgreSQL 15+\n39 Tables · Strict Per-User RLS · Atomic PL/pgSQL RPCs"]
    SupaStore["Supabase Private Storage\n(memories / exports / vision · Expiring Signed URLs)"]
    Gemini["Google Gemini API\n(Categorize · Mood · Huawei Vision · Day Coach · Songs)"]
    Huawei["Huawei Health Kit Cloud REST API (OAuth 2.0)"]
    Music["Music Catalog Adapters\n(iTunes · Deezer · LRCLIB · Spotify PKCE)"]

    User --> SPA
    SPA -->|"Auth / JWT"| SupaAuth
    SPA -->|"Same-Origin /api/v1/* + HttpOnly Unlock Cookie"| API
    SPA --> Domain
    API --> Domain
    API -->|"Service Role + Verified JWT + PL/pgSQL RPCs"| SupaDB
    API -->|"Signed Upload / Read URLs"| SupaStore
    API -->|"Server-Only Secrets"| Gemini
    API -->|"AES-256-GCM Encrypted OAuth Tokens"| Huawei
    API --> Music
```

---

## Technology Stack

| Layer | Technologies | Engineering Purpose |
|---|---|---|
| **Frontend** | React 19, Vite 8, TypeScript, Tailwind CSS v4, `@fontsource/poppins`, Radix UI (`shadcn/ui`), `motion` v12, `lucide-react` | Responsive 5-space SPA with 5 Stitch Light + 5 Warm Dark themes, WCAG 2.1 AA contrast tokens, client `<canvas>` WebP compression & EXIF GPS stripping |
| **Domain Core** | Pure TypeScript (`src/domain/*`, 21 modules), ESLint import boundary guard | 100% pure zero-I/O calculators for PHP integer centavos, weekly rollovers (`Asia/Manila`), cycle phases, habit streaks, `.ics` parsing, and song matching |
| **Backend / BFF** | Node.js 22, TypeScript (`esbuild` compiled `dist-server/server.mjs`), Express, Zod 4, Helmet CSP, `express-rate-limit`, OpenAPI 3.1 (`/api/openapi.json`) | Same-origin BFF isolating all server-only secrets, JWT verification, Diary PIN & AES-256-GCM encryption, AI/Vision pipelines, Huawei OAuth, Spotify PKCE bridge, and `/api/health/ready` |
| **Database & Storage** | Supabase PostgreSQL 15+, 39 tables, 9 versioned SQL migrations, PL/pgSQL ACID RPCs, Private Storage Buckets | Strict `auth.uid() = user_id` RLS on every user table, service-role-only credential tables, atomic multi-table ledger RPCs with `FOR UPDATE` locks |
| **AI & Integrations** | Google Gemini (`@google/genai`), Apple iTunes / Deezer / LRCLIB, Spotify Web Playback SDK (PKCE), Huawei Health Kit Cloud API | Structured JSON outputs with hedged model fallback, RAM-only Huawei screenshot extraction, and non-medical pattern coaching |
| **Quality & Ops** | Vitest 5, Supertest, ESLint 10, Prettier, Strict TypeScript (`tsconfig.strict.json`), GitHub Actions CI, Multi-stage Docker, Render Blueprint (`render.yaml`) | 20 unit test suites + integration security & isolation suites, strict core typecheck, production build gate |

---

## Security & Privacy Architecture (RA 10173 Aligned)

- **Zero Bank Logins or OTP Storage:** You add accounts manually (`last4` max) and Chestlist computes totals from real ledger records. We never ask for bank credentials, MPINs, or OTPs.
- **Defense-in-Depth Isolation:** Every `public.*` user table enforces PostgreSQL RLS alongside Express JWT verification (`req.authUser.id` derived strictly from verified tokens, stripping spoofed `user_id` fields).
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
npm run typecheck          # Full repository TypeScript check
npm run typecheck:strict   # Strict mode (strict: true) across server/, src/domain/, src/services/
npm run lint               # ESLint + pure domain boundary enforcement
npm run test               # 20 unit test suites (domain math, crypto, PIN)
npm run test:integration   # End-to-end API, auth, PIN lockout, encryption & isolation tests
npm run build              # Production Vite SPA (dist/) + compiled Node server (dist-server/server.mjs)
```

---

## Deployment (Render & Docker)

Chestlist deploys as a **single same-origin Node 22 service** (serving both the compiled API and built SPA so `HttpOnly` Diary unlock cookies work seamlessly on Safari and mobile browsers):

- **Render (Native Node or Blueprint):** Use [`render.yaml`](render.yaml) or configure Build Command `npm ci && npm run build`, Start Command `npm start`, and Health Check Path `/api/health/ready`.
- **Docker:**
  ```bash
  docker build -t chestlist .
  docker run -p 3000:3000 --env-file .env.production chestlist
  ```

---

## Documentation Index

Canonical specs and Architecture Decision Records live in [`docs/`](docs/):
- Product & Decisions: [`docs/PRD.md`](docs/PRD.md), [`docs/DECISIONS.md`](docs/DECISIONS.md), [`docs/ROADMAP.md`](docs/ROADMAP.md)
- Design & UX: [`DESIGN.md`](DESIGN.md), [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md), [`docs/UX_FLOWS.md`](docs/UX_FLOWS.md)
- Engineering & Security: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/API.md`](docs/API.md), [`docs/DATABASE.md`](docs/DATABASE.md), [`docs/SECURITY.md`](docs/SECURITY.md), [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md), [`docs/TESTING.md`](docs/TESTING.md)
