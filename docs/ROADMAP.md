# Roadmap

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Last Updated:** 2026-12-22

Work executes sequentially from **Phase A (NOW)** through **Phase F**. Items in **DEFERRED** and **NOT PLANNED** MUST NOT be built unless explicitly promoted by the user.

---

## COMPLETED — Phase A: Foundation, P0 Security, Modularization & Stitch Design Tokens ✅

1. **P0 Security & Schema Hardening (`SECURITY.md`, `DATABASE.md`, `ADR-006`, `ADR-007`)**
   - Add versioned `supabase/migrations/` for missing `categories`, `subcategories`, and `learned_category_rules` with strict RLS + 13 default category seeds.
   - Drop unused `public.expenses` table and prohibited `accounts.account_number` column (`last4` only).
   - Migrate `profiles.theme` to the **5 approved Stitch Light Themes** (`sand-terracotta` default, `blush-espresso`, `pistachio-cream`, `honeybee-amber`, `sakura-blossom`) with automatic remapping for any existing v3 rows (`ADR-025`).
   - Add `authJwt`, `helmet` + CSP, `cors` allowlist, Zod validation, and `express-rate-limit` to Express.
   - Replace client-side FNV-1a `hashPin` with server-only `notes_security` (Argon2id/scrypt + `60s/300s/900s` lockout + 10m unlock token) and AES-256-GCM encryption for `diary_entries.body_ciphertext`.
   - Restrict `localStorage` fallback strictly to dev/demo mode (`ADR-011`).
2. **Code Quality, Tests & CI (`TESTING.md`, `ADR-003`, `ADR-012`)**
   - Unify `Navbar` category warning threshold (`90%` → `80%`).
   - Fix `.github/workflows/keep-alive.yml` YAML and add `.github/workflows/ci.yml`.
   - Install Vitest, React Testing Library, Supertest, ESLint 9, and Prettier; add unit tests (`src/domain/*`) and `100%` RLS isolation tests.
   - Begin decomposing 7,966-line `src/api.ts` into `src/domain/*` and `src/services/*`.
3. **Separate Checklist from Diary (`ADR-013`, `ADR-025`)**
   - Decouple daily Checklist + 5-state Daily Companion from PIN-locked Diary so Checklist is unlocked and ready inside `Planner → Today`.
4. **Stitch Design System & UI Stack Setup (`ADR-016` PASSED, `ADR-025`)**
   - Install `@fontsource/poppins` (`500, 600, 700, 800`), `shadcn/ui` (Radix primitives), and `Animate UI` primitives powered by `motion` v12.
   - Define the 5 exact Stitch Light Theme token sets (`Sand & Terracotta` default) with WCAG 2.1 AA `--c-primary-btn` hardening in `src/index.css`.

---

## COMPLETED — Phase B: Life Core (5-UI Shell, Energy & Cycle, Planner & Sunday Reset) ✅

1. **5-UI Stitch App Shell (`ADR-023`, `ADR-025`):** Collapsible Left Vertical Sidebar (`Overview`, `Planner`, `Energy & Cycle`, `Finances`, `Keepsakes`), Horizontal Module Sub-Tabs, **Discrete Mode** eye toggle, and **Stitch Floating 5-Icon Mobile Capsule Dock** (zero "More" drawer, zero Quick Capture).
2. **Unified `Overview` Dashboard:** Interactive 7-day Week Strip, Sunday Reset modal trigger, Energy & Cycle check-in (honoring Discrete Mode), Top Priorities with inline add, unlocked Checklist Companion progress, and Money Pulse + Alkansya deposit (`R-36`).
3. **Sunday Reset & Weekly History (`ADR-014`, `R-38`, `R-39`):** 4-step Sunday Reset modal runnable anytime Sunday (keeping Finance week cutoff strictly at Sunday `23:59:59 Asia/Manila`), capturing **unaccomplished tasks** (`Carry to next week` / `Move to Inbox` / `Archive`), weekly sleep/mood/finance recap, and immutable `weekly_reviews` history archive.
4. **Unified `Energy & Cycle` Space (`ADR-018`, `ADR-020`, `ADR-021`):**
   - Two clean sub-tabs (`Dashboard` and `Mood & Patterns`).
   - Sleep log + color-coded sleep guide + Energy Battery (`Rest / 30% / 50% / 100%`) + one-way mood flow (`Energy & Cycle` → `Keepsakes → Diary 🔒` only).
   - Opt-in **Menstrual Cycle Tracking** with phases (`Menstrual`, `Follicular`, `Ovulatory`, `Luteal`), period logging, predicted cycle calendar, and RA 10173 SPI protections.
   - **Tier 1 Huawei Integration (Infinix Android + Huawei Health):** `"Import Huawei Health Screenshot"` via Gemini Vision (zero API wait, works day 1, RAM-only & immediately wiped).
   - **Gemini AI Energy Day Coach & Pattern Analysis** (deterministic capacity + AI suggestions user confirms).
5. **Core `Planner` Space (`ADR-015`, `ADR-022`):** `Today` (inline add, custom time blocks, Top 3, Affirmation, Hydration cups, End-of-Day notes, unlocked Checklist & 5-state Companion) and `Calendar` (Weekly/Monthly + 4 priority levels + Tasks/Projects queues + toggleable quiet Finances Debt/Savings deadline markers).

---

## COMPLETED — Phase C: Planner Habits & Goals ✅

1. **`Planner → Habits` (`R-40`–`R-42`):** 12 monthly daily habit grids (up to 15/mo), 1-click ticking, **5-Stage Growing Habit Tree & Daily Forest**, goal-based streaks, habit time tracking & archive, Weekly/Monthly/Yearly habits, Monthly Learning & Reflection, Overview 1-tap Habit Tree card, and self-updating **Yearly Dashboard**.
2. **`Planner → Goals`:** **6 Areas of Life Compass** (Board & Table views across `Current Reality`, `Ideal Vision`, `Non-Negotiables`, `Challenges`, `Opportunities`), Monthly/Yearly **Goals & Sub-Goals**, 6-area progress bars, status donut, **Word of the Year**, and **Yearly Focus**.
3. **Calm Reset Snapshot Table (`R-29`):** Added `calm_reset_snapshots` with strict RLS in migration `0004` *(live Deezer/Spotify external adapter & Playwright E2E remain optional follow-up polish when external API keys are connected)*.

---

## COMPLETED — Phase D: Compact Focus Timer, Warm Dark Mode, `.ics` Import & Android Sync ✅

- **Compact Optional Focus Timer (`ADR-015`, `ADR-025`):** Unobtrusive silent `15m / 25m / 45m` `Start / Pause / Reset` timer card tucked cleanly inside `Planner → Today` + calm, non-judgmental **Planned vs. Actual** reflection (`focus_sessions`).
- **Warm Dark Mode (`ADR-025`):** Warm matte dark variants across all **5 Stitch themes** (`[data-mode="dark"]`, zero `#000000`, CSP-safe FOUC prevention + `color-scheme` sync) + swappable Habit Tree styles (`Leafy`, `Sakura`, `Pine`).
- **Lightweight `.ics` Calendar Import (`ADR-022`):** Upload school/work `.ics` timetables (`<= 1 MB`) directly into `Planner → Calendar` with user-confirmed preview and automatic duplicate skipping.
- **Tier 2 Health Sync (Infinix Android):** Personal SHA-256 hashed token-authenticated webhook (`POST /api/v1/energy-cycle/health-sync`) with generate/rotate/revoke UI and copy-paste **MacroDroid / Tasker** JSON setup card inside `Energy & Cycle → Dashboard`.

---

## COMPLETED — Phase E: Keepsakes → Unlocked Bookshelf & Monthly Photo Calendar (`ADR-017`) ✅

- Unlocked **`Bookshelf`** sub-tab sitting cleanly beside PIN-locked `Diary 🔒` inside `Keepsakes` (zero Diary PIN friction, strict per-user Auth + RLS + private Storage signed URLs).
- Monthly calendar where tapping any date saves up to **5 client-compressed WebP photos** (`<= 500 KB`, EXIF GPS stripped via HTML5 `<canvas>`, private Storage signed URLs) with custom frame styles (`Instant Print`, `Postage Stamp`, `Clean Minimal`), accent color, sticker, caption, and full-size Lightbox.
- Automatic compilation into customizable **Monthly Book Spines** (8 Stitch colors, 4 textures, custom titles & favorite quotes) on the visual **Shelf of Years**, plus Flip-Through Photo Book & Favorites filter.

---

## COMPLETED — Phase F: Direct Huawei Health Kit OAuth & Chesty Companion ✅

- **Tier 3 Direct Huawei Integration (`ADR-018`, `ADR-020`, `ADR-024`):** Express OAuth 2.0 flow (`GET /auth-url`, CSRF-verified `GET /callback`, auto-refreshing `POST /sync`, token-wiping `DELETE /disconnect`) against **Huawei Health Kit Cloud REST API** (`health-api.cloud.huawei.com`) with minimum read-only scopes (sleep, steps, resting HR, stress), dedicated AES-256-GCM encryption in service-role-only `health_integrations`, and a collapsible setup & sync card inside `Energy & Cycle → Dashboard`.
- **Chesty Companion (`R-32`–`R-34`):** Cozy original SVG companion tucked cleanly inside `Overview` + **Chesty Closet Dialog** (zero extra sidebar tabs!), backed by an **append-only Stars ledger** (`reward_events`), 5 non-downgrading Evolution Stages, calm daily check-in streaks (`+5 ★`), automatic milestone Stars (Habit Full Bloom, Sunday Reset, Savings Deposit), and 9 Closet items across Hats, Accessories, and Auras — strictly independent from Planner's Daily Checklist Companion (`R-27`–`R-28`).

---

## NOW — Launch Plan for January 1, 2027

Ches starts using Chestlist daily on **January 1, 2027**; everything below "Needed by January 1" must be done by **December 31, 2026**. The launch is the installable web app; the React Native (Expo) phone app moves to 2027.

### Done (live)
- Daily morning/night check-ins, year grids (Energy & Cycle → Trackers) and the shared check-in streak (`ADR-030`).
- Focus timer labels, Achievements, Cravings (`ADR-031`); Cravings linked to expenses (`ADR-042`).
- Yearly goals + Letter to future me (`ADR-032`).
- Installable web app with shortcuts and offline check-ins (`ADR-037`); push reminders (`ADR-039`); first-use setup (`ADR-040`); habit pick days (`ADR-041`).
- Google Calendar via Google sign-in (`ADR-029`), with calendars read in parallel.
- Pages have their own URLs (`ADR-044`); faster first load (parallel reads, Overview shows before Planner data).

### Needed by January 1
| When | What | Status |
|---|---|---|
| Dec 16 | Turn on the safe money saving: apply `supabase/migrations/20261215000200_atomic_finance_rpcs.sql` to the live database | **Done** — fixed to match the live schema (PR #14) and applied to live Supabase on Dec 16 with Ches's go-ahead, so Finances now uses the overpayment guard and all-or-nothing saves |
| Dec 16–17 | Remove `chestlist-skills-plugin.zip` from the repo root | **Done** (Dec 16 colour-contrast PR) |
| Dec 16–18 | Accessibility fixes, one at a time (`docs/TESTING.md` §4.1) | Sub-tab panels **done** (PR #13); colour contrast **done** Dec 16 (832 failing elements → 0 across all 300 theme × mode × page checks); button names that match their visible text **done** Dec 16 (620 flagged elements on 180 checks → 0); left: scrollable Habits grid |
| Dec 16–22 | Pick the redesign direction | **Done** — Ches approved the mockups on Dec 22 (ADR-063) |
| Dec 18–22 | Apply the chosen design (laptop first) | **Done** — five spaces redesigned Dec 18; calm pass, Meals and receipt scan live Dec 22 (PR #18). Bunny-style icons to replace Fluent 3D are still open |
| Dec 22 | Library, Learning and Bucket list (ADR-064) | **Done** — live Dec 22 (PR #19), migration applied |
| Dec 19 | Ches's bunny mood stickers in the check-in and Energy & Cycle (ADR-060) | **Done** — the Diary still uses its separate 10-emoji set |
| Dec 22 | Web completion fixes (pop-ups as real dialogs, saved messages read aloud, confirm before deleting tasks and goals, button names, all-caps labels, battery gap) and savings withdraw (ADR-062) | **Done** — live Dec 22 (PR #17), migration applied |
| Dec 24 | Full check (desktop + phone, 5 themes light + Warm Dark, accessibility) with `npm run test:e2e:all-tabs` | To do |
| Dec 26 | Final security pass; demo account off on the live site; decide on sign-ups and minimum password length | To do (needs Ches's go-ahead) |
| Dec 27–28 | Add Meals, receipt scan, withdraw limits, Library, Learning and Bucket list to `docs/UAT.md` | To do |
| Dec 29–30 | UAT on the web version with a real account (include a money test: budget, savings deposit and withdrawal, debt payment, account balance) | To do |
| Dec 31 | Phone pass 2 (including how phones reach the three new spaces), then backup and launch check | To do |
| Anytime | Huawei Health Kit automatic sleep sync (`ADR-018`) | Identity verified and application submitted Dec 17; waiting on Huawei's review |
| Optional | Photo analyzer for the Bookshelf | Optional for Jan 1 |
| After launch | Move the rest of `apps/web/src/api.ts` (8,760 lines) into typed hooks (Phase 3) | Not needed for Jan 1 |

### During 2027 (data collects from January 1 anyway)
- **Chestlist Wrapped** and extras — must be ready before **December 1, 2027**.
- Insights / patterns and the monthly mini-Wrapped (need a few weeks of data first).
- React Native (Expo) phone app; automatic screen time there.
- On this day, positive jar, Chesty reacts; Career module (2027–2028).

### Considered and not needed before launch
- A second backend language (e.g. a Python insights service): insights are a 2027 item, and a second service adds hosting cost to the ₱0 setup. Revisit with the insights work.

---

## PLATFORM MODERNIZATION (`ADR-043` — Render-Safe Phased Rollout)

- **Phase 1 (COMPLETED ✅):** Compiled ESM server bundle, Render Blueprint (`render.yaml`) & multi-stage `Dockerfile`, `tsconfig.strict.json`, `/api/health/ready`, `/api/openapi.json`, atomic PL/pgSQL Finance RPCs (`20261215000200_atomic_finance_rpcs.sql`), `.gitattributes`, pruned/bespoke Chestlist skills, `CLAUDE.md`, `DESIGN.md`, and root `README.md`.
- **Phase 2A (COMPLETED ✅):** Full `npm workspaces` monorepo (`packages/domain`, `apps/api`, `apps/web`) preserving Render's root build/start contract (`apps/api/dist/server.mjs`), native **Hono** core (`/api/health`, hardened `/api/health/ready`, `/api/openapi.json`, Scalar `/api/docs`, and typed `/api/v1/finances/*` backed by user-JWT `SECURITY INVOKER` PL/pgSQL RPCs + `InMemoryFinanceStore`), **TanStack Query** (`QueryClientProvider`, `useFinances.ts`), end-to-end typed Hono RPC (`hc<AppType>` via `@chestlist/api/rpc`), and hardened PR #2 SQL/readiness fixes.
- **Phase 2B (COMPLETED ✅):** Migrated 6 additional Express routers (`companion`, `extras`, `reminders`, `habits`, `compass`, `checkins`) onto native Hono v4 with shared auth/validation/`64 KB` bodyLimit middleware and retired 7 legacy Express files; wired live Finance mutations through typed Hono `/api/v1/finances/*` RPCs (with `501 RPC_NOT_DEPLOYED` pre-migration fallback) + TanStack Query cache sync/logout wipe; upgraded `companion`, `extras`, and `reminders` web services to `hc<AppType>` RPC; extracted pure `debtChannels.ts` and `smsParser.ts` from `apps/web/src/api.ts` into `@chestlist/domain`.
- **Phase 2C (COMPLETED ✅):** Migrated all remaining 7 Express routers (`notes`, `bookshelf`, `spotifyAuth`, `huawei`, `planner`, `energyCycle`, `ai`) onto native Hono v4, replaced `helmet`, `cors`, `cookie-parser`, and `express-rate-limit` with native Hono middleware, rewrote `apps/api/src/server.ts` on native Node HTTP + Hono, deleted all 11 legacy Express route/middleware files, and uninstalled Express (66 packages removed).
- **Phase 2C hardening (COMPLETED ✅, PR #10):** Server no longer crashes on bad request addresses; rate limiter trusts only Render's proxy and groups IPv6 users fairly; broken JSON is rejected with `400 INVALID_JSON`; Finance saves are tied to the signed-in account so a mid-save sign-out can't write to the wrong account. **Open:** the atomic Finance SQL migration is not yet applied to the live Supabase database (checked 2026-12-16).
- **Phase 3 (OPTIONAL FOLLOW-UP):** Finish decomposing remaining legacy client queries in `apps/web/src/api.ts` into modular TanStack Query hooks and enable full-repo `strict: true` across legacy React views.

---

## DEFERRED — Future Recommendations (Not in Active Scope)

- **Detailed Workout Logs** (exercises, sets, weight, reps) and **Meal & Calorie Logs** (`ADR-019` — explicitly deferred by user).
- Transaction splits (`split_parent_id`).
- WebAuthn passkeys for sign-in & Diary unlock.
- Debt Snowball vs. Avalanche payoff comparator.
- Configurable pay-cycle budgets (15th/30th) alongside weekly mode.
- ~~Installable PWA with Web Push notifications.~~ Shipped (`ADR-037`, `ADR-039`).

---

## NOT PLANNED (Permanent Anti-Roadmap)

- Live bank syncing, Open Finance connectors, bank credentials, MPINs, or OTP storage.
- On-device SMS inbox scanning permissions.
- Wallet transit/ticket/loyalty passes. ~~Camera receipt OCR~~ allowed for the grocery list only (`ADR-063`).
- Background audio, lofi radio, vinyl static, or ambient chimes.
- ~~Spotify user-library OAuth linking.~~ Superseded by `ADR-026` (2026-12-12): read-only Spotify listening taste (top items + recent plays) for song suggestions. Spotify playlist/library writes remain not planned.
- Global Quick Capture (`Cmd+K`) modal/bar or Mobile "More" overflow drawer (`ADR-025`).
- Separate Vision Board tab or Overview Focus Timer (`ADR-025`).
- Medical/clinical diagnosis or contraception claims.
- Copying third-party app designs verbatim or publishing fake social proof.
