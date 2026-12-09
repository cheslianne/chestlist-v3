# Changelog

All notable changes to **Chestlist** are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and Semantic Versioning.

---

## [Unreleased]

### Added
- **v4.0 Life + Finance OS Blueprint across all 17 documents in `docs/` (Visual Approval Gate PASSED — `ADR-025`):**
  - **Approved 5-Theme Stitch UI Kit Design System & Bold Poppins (`ADR-016`, `ADR-025`):** Exact 5 Stitch Light Themes with **Sand & Terracotta** default (`sand-terracotta`, `blush-espresso`, `pistachio-cream`, `honeybee-amber`, `sakura-blossom`) + WCAG 2.1 AA small-text hardening (`--c-primary-btn`), **ExtraBold/Bold Poppins** (`@fontsource/poppins`) across all themes, and **`shadcn/ui` + `Animate UI`** (`motion` v12) tactile primitives. Warm Dark Mode deferred to Phase D.
  - **Streamlined 5-UI Consolidated Navigation (`ADR-025`, supersedes `ADR-013`):** 5 clean spaces (`Overview`, `Planner` [`Today · Calendar · Habits · Goals`], `Energy & Cycle` [`Dashboard · Mood & Patterns`], `Finances` [`Budget · Savings · Debt & Wallet`], `Keepsakes` [`Diary 🔒 · Bookshelf`]) with collapsible vertical sidebar on desktop and **Stitch Floating 5-Icon Capsule Dock** on mobile (eliminating Mobile "More" drawer & removing Global Quick Capture), retaining **Discrete Mode** (`ADR-023`) and separating unlocked Checklist from PIN-locked Diary (`ADR-021`).
  - **Sunday Reset & Unaccomplished Weekly History (`ADR-014`):** Dedicated Sunday Reset ritual (safe for Sunday evening expenses with Monday `00:00` cutoff) capturing completed vs. unaccomplished tasks (`Carry to next week`, `Move to Inbox`, `Archive`) into immutable `weekly_reviews` snapshots.
  - **Unified `Energy & Cycle` Space (`ADR-018`, `ADR-020`):** Sleep + Energy Arc Scrubber + opt-in Menstrual Cycle phases + Mood & Weather + Gemini AI Energy Day Coach & Pattern Analysis + 3-tier **Huawei Smartwatch (Infinix Android + Huawei Health)** sync strategy (Gemini Vision screenshot → MacroDroid/Tasker webhook → Huawei Health Kit Cloud REST API Developer Sandbox) with RA 10173 SPI protections.
  - **Original `Planner` & `Keepsakes` Specs (`ADR-015`, `ADR-017`, `ADR-022`):** `Today` (with Phase D compact optional Focus Timer), `Calendar` (quiet Finances deadline markers + Phase D `.ics` timetable import), `Habits` (5-Stage Growing Habit Tree, Daily Forest & Yearly Dashboard), `Goals` (6-Area Life Compass + Word of the Year), PIN-locked `Diary 🔒`, and Phase E unlocked `Bookshelf` (max 5 EXIF-stripped WebP photos/day in private Supabase Storage).
  - **Personal-First + Close-Friends Rollout (`ADR-024`)** & explicitly deferred Workout/Meal calorie logs (`ADR-019`).
- **Phase A Implementation (Foundation, P0 Security, Stitch Design System & Checklist Separation):**
  - **Stitch 5-Theme Design System & Bold Poppins (`ADR-025`):** Bundled self-hosted `@fontsource/poppins` (`500, 600, 700, 800`), rolled out all **5 Stitch Light Themes** (`Sand & Terracotta` default) with WCAG AA `--c-primary-btn` hardening across `src/index.css`, `ThemeSwitcher`, `LandingView`, `SignUpView`, and `Navbar`, and added `src/components/ui/` primitives (`StitchButton`, `StitchCard`, `StitchMedallion`, `StitchProgressTrack`, `StitchAnimatedTabs`, `StitchDialog`) built on Radix UI + `motion` v12.
  - **Separated Unlocked Checklist from PIN-Locked Diary (`ADR-013`, `ADR-025`):** Created standalone unlocked `ChecklistView` with top-level `Checklist` navigation and updated `NotesView` into dedicated PIN-locked **Private Diary**.
  - **Server-Verified Diary PIN & AES-256-GCM Encryption (`ADR-006`):** Modularized Express backend (`server/app.ts`, `server/config.ts`, `server/middleware/*`, `server/services/crypto.ts`, `server/services/pin.ts`, `server/services/notesStore.ts`, `server/routes/notes.ts`, `server/routes/ai.ts`) with scrypt PIN verification, 5-attempt escalating lockout (`60s/300s/900s`), 10m sliding HttpOnly unlock cookies, password-verified Forgot PIN preserving entries, AES-256-GCM diary encryption, Helmet + CORS + rate limits + JWT guards.
  - **Schema Drift & Security Remediation (`ADR-002`, `ADR-003`, `ADR-007`, `ADR-011`):** Added sequential SQL migrations (`supabase/migrations/20261209000100_*` and `20261209000200_*`), unified `Navbar` category warning threshold (`90%` → `80%`), restricted browser local Demo Mode strictly to dev (`VITE_ENABLE_DEMO_MODE=true`), repaired `.github/workflows/keep-alive.yml`, and added `.github/workflows/ci.yml`.
  - **Domain Modularization & Automated Tests (`ADR-012`):** Created pure zero-I/O calculators in `src/domain/` (`money`, `dates`, `budget`, `savings`, `debt`, `checklist`), Vitest unit tests, Supertest security integration tests, ESLint 9, and Prettier.
- **Phase B Implementation (5-UI Stitch Shell, Overview, Sunday Reset, Energy & Cycle, and Core Planner):**
  - **Phase B Database Migration (`supabase/migrations/20261209000300_phase_b_life_core.sql`):** Added `projects`, `tasks`, `daily_plans`, `time_blocks`, `weekly_reviews`, `daily_energy_logs`, `cycle_settings` (opt-in `tracking_enabled DEFAULT false`), `cycle_logs` (`notes_ciphertext` AES-256-GCM encrypted), and `ai_energy_insights` with strict per-user RLS in the same migration.
  - **Pure Zero-I/O Phase B Domain Calculators:** Added `src/domain/cycle.ts` (`R-43`), `src/domain/energy.ts` (`R-45`), and `src/domain/planner.ts` (`R-38`, `R-39`, `ADR-022`) with comprehensive Vitest unit tests.
  - **Hardened Express Phase B Backend (`server/services/lifeStore.ts`, `server/routes/energyCycle.ts`, `server/routes/planner.ts`):** Added JWT-protected `/api/v1/energy-cycle/*`, `/api/v1/planner/*`, `/api/v1/tasks/*`, `/api/v1/projects/*`, and `/api/v1/reviews/*` routes with RA 10173 explicit consent enforcement, AES-256-GCM cycle notes encryption, magic-byte-verified RAM-only Huawei Health screenshot extraction, Gemini Energy Day Coach & 14–60 day Pattern Insights, and Sunday Reset immutable unaccomplished snapshots.
  - **Approved 5-UI Stitch Shell & Views (`ADR-023`, `ADR-025`):** Built collapsible Left Vertical Sidebar + Floating 5-Icon Mobile Capsule Dock (`src/layout/*`), one-click **Discrete Mode** (`useDiscreteMode`), unified `OverviewView` + 4-step `SundayResetModal` with past unaccomplished history, `EnergyCycleView` (`Dashboard` & `Mood & Patterns`), `PlannerView` (`Today` & `Calendar` with quiet Finance deadline markers + Smart Queues + 4 Priority Levels + Project Manager + unlocked Checklist Companion), consolidated `FinancesView` (`Budget · Savings · Debt & Wallet`), and `KeepsakesView` (PIN-locked `Diary 🔒` with one-way Energy mood pre-fill per `ADR-021` + unlocked `Bookshelf` preview).
- **Phase C Implementation (`Planner → Habits`, `Planner → Goals`, & Overview Habit Tree Bloom):**
  - **Phase C Database Migration (`supabase/migrations/20261209000400_phase_c_habits_and_goals.sql`):** Added `habits`, `habit_logs`, `monthly_learnings`, `life_compass_items`, `life_goals`, `life_subgoals`, `vision_board_years`, and `calm_reset_snapshots` with strict per-user RLS enabled in the same migration.
  - **Pure Domain Calculators (`src/domain/habits.ts`, `src/domain/goals.ts`):** Implemented the 5-Stage Growing Habit Tree (`R-40`), consecutive + goal-based weekly streaks (`R-41`), Monthly Grid + Daily Forest + Weekly Progress Bars + Momentum Rings, self-updating Yearly Dashboard combining Sleep & Mood (`R-42`), 6 Areas of Life Goal Progress, and Year-at-a-Glance Donut.
  - **Hardened Express Backend (`server/services/growthStore.ts`, `server/routes/habits.ts`, `server/routes/compass.ts`):** Added JWT-protected `/api/v1/habits/*`, `/api/v1/compass/*`, and `/api/v1/vision/:year` endpoints with active cadence limits, 1-click tick recalculation, sub-goal auto-status sync, and strict per-user isolation.
  - **Stitch UI Views (`HabitTreeIllustration`, `HabitsSubView`, `GoalsSubView`, & `OverviewView`):** Added Today's Growing Habit Tree 1-tap bloom card to `Overview`, wired real weekly habit completion into `SundayResetModal`, and replaced the Phase C placeholders in `Planner → Habits` and `Planner → Goals` with full interactive monthly grids, Daily Forest, Yearly Overview, Word of the Year, Goals & Sub-Goals, and Board/Table Life Compass.
- **Phase D Implementation (Warm Dark Mode, Compact Focus Timer, `.ics` Import & Infinix Android Health Sync):**
  - **Phase D Database Migration (`supabase/migrations/20261209000500_phase_d_focus_dark_ics_webhook.sql`):** Added `focus_sessions` with strict per-user RLS, service-role-only `health_sync_tokens` (SHA-256 hash storage, revoked from `anon`/`authenticated`), idempotent `.ics` partial unique index on `time_blocks`, and `profiles.color_mode` / `profiles.icon_pack_tree`.
  - **Warm Dark Mode & Swappable Tree Styles (`src/index.css`, `src/hooks/useColorMode.ts`, `public/theme-init.js`):** Added WCAG-AA warm matte Dark Mode palettes (`[data-mode="dark"]`, zero `#000000`) across all 5 Stitch themes with CSP-safe FOUC prevention, `color-scheme` meta sync, cross-tab `storage` sync, sidebar/mobile header toggle, and swappable Habit Tree styles (`Leafy`, `Sakura`, `Pine`).
  - **Compact Optional Focus Timer (`src/domain/focus.ts`, `src/components/CompactFocusTimer.tsx`):** Added silent `15m / 25m / 45m` timer with task/block linking and gentle **Planned vs. Actual** reflection tucked cleanly inside `Planner → Today` (never on `Overview`).
  - **Lightweight `.ics` Calendar Import (`src/domain/ics.ts`, `POST /api/v1/planner/import-ics`):** Added pure RFC 5545 parser (strict 1 MB cap, Asia/Manila UTC shift, weekly `RRULE` expansion, zero URL/script execution) with user-confirmed preview and automatic duplicate skipping in `Planner → Calendar`.
  - **Tier 2 Infinix Android Auto-Sync Webhook (`POST /api/v1/energy-cycle/health-sync`):** Added one-time generated personal sync token (SHA-256 hashed + constant-time verified, instant revoke, zero raw biometric logging) and collapsible MacroDroid/Tasker setup card inside `Energy & Cycle → Dashboard`.
- **Phase E Implementation (`Keepsakes → Unlocked Monthly Photo Bookshelf` — `ADR-017`, `R-47`):**
  - **Phase E Database & Storage Migration (`supabase/migrations/20261209000600_phase_e_bookshelf_memories.sql`):** Added `memory_books`, `memory_days`, and `memory_photos` (`CHECK (sort_order BETWEEN 0 AND 4)` & `byte_size <= 512000`) with strict per-user RLS plus private Supabase Storage bucket `memories` (`image/webp` only, per-user folder RLS).
  - **Pure Domain & EXIF-Stripping WebP Compressor (`src/domain/bookshelf.ts`, `src/lib/photoCompress.ts`):** Enforced max 5 WebP photos/day (`R-47`), real WebP magic-byte verification, adaptive client-side `<canvas>` compression (`<= 500 KB` full + `320px` thumbnail) that automatically strips GPS/camera EXIF metadata before upload.
  - **Hardened Express Backend (`server/services/bookshelfStore.ts`, `server/routes/bookshelf.ts`):** Added JWT-protected unlocked `/api/v1/bookshelf/*` routes issuing 1-hour private signed Storage URLs, strict storage-path prefix checks, and automatic Storage object cleanup on delete.
  - **Tactile Stitch UI (`src/views/keepsakes/BookshelfSubView.tsx`, `KeepsakesView.tsx`):** Built the **Shelf of Years** (customizable monthly book spines, textures & favorite quotes), **Monthly Photo Calendar** with day editor (up to 5 photos, caption, sticker, accent, favorite), **Flip-Through Photo Book** (`Instant Print`, `Postage Stamp`, `Clean Minimal` frames + Favorites filter), and full-size Lightbox viewer.
- **Phase F Implementation (Direct Huawei Health Kit Cloud OAuth & Chesty Companion — `ADR-018`, `ADR-020`, `R-32`–`R-34`):**
  - **Phase F Database Migration (`supabase/migrations/20261209000700_phase_f_huawei_oauth_and_chesty.sql`):** Added service-role-only `health_integrations` (revoked from `anon`/`authenticated`, storing AES-256-GCM encrypted OAuth tokens) plus RLS-protected `companion`, append-only `reward_events`, seeded `closet_items` (9 items), and `user_inventory`.
  - **Tier 3 Direct Huawei Health Kit Cloud OAuth (`src/domain/huawei.ts`, `server/routes/huawei.ts`, `EnergyCycleView.tsx`):** Implemented HMAC-signed CSRF `state`, minimal read-only scopes (`sleep`, `step`, `heartrate`, `stress`), AES-256-GCM token encryption at rest, transparent expired-token refresh during `POST /api/v1/integrations/huawei/sync`, instant token wipe on `DELETE /disconnect`, and collapsible 3-step setup/sync card in `Energy & Cycle → Dashboard`.
  - **Chesty Companion & Closet (`src/domain/companion.ts`, `server/routes/companion.ts`, `ChestyIllustration.tsx`, `ChestyClosetModal.tsx`, `OverviewView.tsx`):** Added animated original SVG Chesty buddy inside `Overview` with 5 non-downgrading Evolution Stages, append-only Stars ledger (`+5 ★` daily check-in, `+10 ★` Habit Full Bloom, `+15 ★` Sunday Reset, `+5 ★` Savings Deposit), inline rename, and 9 Closet Hats/Accessories/Auras while preserving the exact 5-UI Stitch navigation.
- **Post-Review Fixes (AI Categorization/Recommendations & Infinix Huawei Health Import):**
  - Fixed `server.ts` to load both `.env` and `.env.local`, upgraded default Gemini model to stable `gemini-3.5-flash-lite` (with `gemini-3.6-flash` fallback and model-safe `thinkingConfig` gating), fixed dev Demo Mode AI auth friction, and added a pure Philippine-student fallback categorizer (`src/domain/categorizer.ts`) so Budget auto-categorization and Energy Day Coach recommendations always work seamlessly.
  - Added **AI Day Recommendation** card directly onto `Energy & Cycle → Dashboard` and added **Huawei JSON** bulk import (`POST /api/v1/energy-cycle/import-huawei-json` + `parseHuaweiHealthExportJson`) for Infinix & non-Huawei Android phones where "Huawei Health Kit" does not appear under Data sharing and authorization.
- **Private Diary Enhancements (Real Song Recommendations, Auto-Read AI & Keyboard PIN Entry):**
  - **Real Song Recommendations, Live Search & 30s Audio Previews (`src/domain/songs.ts`, `server/routes/ai.ts`, `SongSuggestionsPanel.tsx`, `AttachedSongPlayer.tsx`):** Replaced fictional mock songs with `POST /api/recommend-songs` and `GET /api/search-songs` (Gemini AI + Apple iTunes PH / Deezer public search + curated real OPM & Western fallback), real album covers, playable 30-second HTML5 audio previews with seekable progress bar, and direct "Open full" music app links.
  - **Automatic AI Diary Reading (`NotesView.tsx`):** Added a smooth `1.8s` debounced auto-reader that automatically analyzes mood, language, and one-line reflection once the user pauses writing (3+ words), while keeping the manual "Read my entry" button for on-demand re-reads.
  - **Seamless Physical Keyboard PIN Entry (`NotesPinGate.tsx`):** Replaced re-binding keydown listeners with a single ref-backed keyboard listener supporting top-row `0–9`, `Numpad0–9`, `Backspace`/`Delete`, `Escape`, and paste, paired with a visually-hidden accessible numeric `<input inputMode="numeric">` alongside the clickable on-screen keypad.

---

## [3.0.0] — 2026-12-07 (`chestlist-v3`)

### Added
- **Budget Tracker UI Polish (PR #1):** Improved visual hierarchy, WCAG-AA color contrast across all 4 themes (`src/index.css`), interactive DonutChart and WeeklyBarChart inspection, and mobile UX refinements.
- **Customizable Categories & Subcategories:** Expanded to 13 Philippine-tailored default categories with 60+ subcategories, legacy alias support, `ManageCategoriesModal`, `CategoryDeleteModal`, and `learned_category_rules`.
- **10 Diary Mood Tags:** Added `Inspired` and `Yearning` with EN/TL/Taglish detection and Gemini structured mood analysis (`POST /api/analyze-note`).
- **AI Engineering Tooling:** Added `.claude/agents/` (`code-reviewer`, `screenshot-ui-analyzer`, `ui-designer`) and 21 skills under `.claude/skills/`.
- **Express AI Server (`server.ts`):** Added `/api/health`, `/api/categorize-expense`, and `/api/analyze-note` using `@google/genai` with hedged fallback.

### Known Issues (Tracked in `docs/ROADMAP.md` Phase A)
- `supabase/schema.sql` is missing `categories`, `subcategories`, and `learned_category_rules`, and retains deprecated `expenses` and `accounts.account_number`.
- Notes PIN currently runs client-side (FNV-1a) and diary content is plaintext; server-verified Argon2id/scrypt + AES-256-GCM encryption prioritized in Phase A (`ADR-006`).
- `.github/workflows/keep-alive.yml` requires valid GitHub Actions YAML; automated tests not yet installed.

---

## [2.0.0] — 2026-11-13 (`chestlistv2`)

### Added
- React 19 + Vite 8 + Tailwind CSS v4 + Motion + Lucide frontend prototype with Supabase RLS schema and server-side Google Gemini integration.

---

## [0.1.0] — 2026-11-09 (`chestlist` v1)

### Added
- Foundational Frontend & Backend PRDs (Business Rules `R-1`–`R-37`), Decision Log (`C1`–`C17`), Stitch Design Package, and initial Fastify + Prisma + PostgreSQL backend reference.
