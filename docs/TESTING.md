# Testing Strategy

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Last Updated:** 2026-12-22

Every financial rule, Sunday Reset carry-over, cycle phase calculation, habit tree progression, security boundary, RLS policy, and critical user journey MUST be verified automatically.

> **Current Status (Dec 22, 2026):** 68 unit files (340 tests) and 38 integration files (148 tests) pass. The tree in §2 is the original target; see `tests/` for the real file names.

---

## 1. Testing Goals

- **Financial Integrity (`R-1`–`R-22`, `R-36`):** Exact integer centavo math, unified `80%`/`100%` category alerts, overpayment rejection, duplicate `external_ref` blocking, and `Asia/Manila` Monday–Sunday boundaries.
- **Sunday Reset & Weekly History (`R-38`, `R-39`):** Accurate detection of unaccomplished tasks, atomic disposition (`moved_next_week` / `inbox` / `archived`), immutable `weekly_reviews` snapshot creation, and idempotent re-runs.
- **Energy & Cycle Math (`R-43`–`R-46`, `R-50`):** Accurate cycle day & phase computation (`Menstrual`, `Follicular`, `Ovulatory`, `Luteal`) across custom cycle lengths (`20–45` days), deterministic daily capacity minutes from Sleep + Energy + Cycle, safe Gemini Day Coach JSON validation, Huawei screenshot Vision parsing, and one-way Diary mood isolation (Diary moods never appear in `Energy & Cycle`).
- **Habits & Growing Tree (`R-40`–`R-42`):** Exact 5-stage Habit Tree mapping (`0%`, `1–39%`, `40–69%`, `70–99%`, `100%`), weekly goal-based streaks (never breaking unfairly on planned rest days), Daily Forest data, and Yearly Dashboard aggregates.
- **Security, SPI & Isolation (`ADR-006`, `ADR-017`, `ADR-020`, `ADR-023`):** `100%` cross-user RLS isolation on every Postgres table & the private Storage bucket (`memories`), Diary PIN scrypt + escalating lockout (`60s/300s/900s`) + 10m timeout, AES-256-GCM diary & cycle note encryption, Bookshelf `<= 5` photos/day cap & EXIF GPS stripping, Discrete Mode masking (`₱••••` & neutral cycle copy), OTP stripping on SMS paste, and `.ics` parser safety.
- **Accessibility & Multi-Theme:** Zero critical/serious axe violations across all **4 themes** (`Blush & Espresso` default, `Pistachio Cream`, `Honeybee Amber`, `Sakura Blossom`), light and Warm Dark, on Desktop (`1440px`) and Mobile (`390px`).

---

## 2. Test Types & File Structure

```text
tests/
├── unit/
│   ├── domain/
│   │   ├── money.test.ts            # Centavos, R-1 to R-5, R-36
│   │   ├── dates.test.ts            # Asia/Manila week boundaries & Sunday Reset timing safety
│   │   ├── budget.test.ts           # 80%/100% alerts, daily target, zero carryover
│   │   ├── savings.test.ts          # Pace math R-12, off-pace R-13, earmark R-14
│   │   ├── debt.test.ts             # Overpayment R-17, status R-18, target date R-21
│   │   ├── checklist.test.ts        # Companion 5 states R-27, status sync R-28
│   │   ├── habits.test.ts           # 5-stage Tree R-40, goal-based streaks R-41, yearly R-42
│   │   ├── cycle.test.ts            # Cycle phases R-43, custom lengths, predictions
│   │   └── energy.test.ts           # Deterministic capacity calculator R-45
│   ├── services/
│   │   ├── sms-parser.test.ts       # OTP stripping, debit/credit, dedupe
│   │   ├── ics-parser.test.ts       # .ics VEVENT/RRULE timetable import & size/safety checks
│   │   ├── crypto-pin.test.ts       # AES-256-GCM roundtrip & scrypt verify
│   │   └── image-compression.test.ts# WebP resize, <= 500KB & EXIF GPS strip R-47
│   └── components/
│       ├── VerticalSidebar.test.tsx # Space navigation, Mobile capsule dock, Discrete Mode toggle
│       ├── CategoryLimitsGrid.test.tsx
│       ├── EnergyArcSelector.test.tsx
│       └── NotesPinGate.test.tsx
├── integration/
│   ├── auth-jwt.test.ts             # JWT enforcement & user_id spoof rejection
│   ├── rls-isolation.test.ts        # 100% of public.* tables + Storage buckets (User A vs B)
│   ├── ai-routes.test.ts            # Categorize, Analyze Note, Day Coach, Vision screenshot fallback
│   ├── notes-security.test.ts       # PIN lockout, password reset preserves encrypted diary, one-way mood isolation
│   ├── ledger-atomicity.test.ts     # Idempotency-Key, external_ref 409, overpayment 422
│   ├── sunday-reset.test.ts         # Unaccomplished triage + immutable weekly_reviews + Sunday evening cutoff safety
│   ├── energy-cycle-huawei.test.ts  # Cycle SPI consent, Huawei OAuth token encryption & refresh
│   └── bookshelf-uploads.test.ts    # Signed URLs, 5-photo/day cap enforcement, Storage delete
├── e2e/
│   ├── navigation-and-overview.spec.ts
│   ├── planner-and-sunday-reset.spec.ts
│   ├── habits-and-goals.spec.ts
│   ├── energy-cycle-and-coach.spec.ts
│   ├── finances-and-wallet.spec.ts
│   ├── keepsakes-diary-bookshelf.spec.ts
│   ├── theme-a11y.spec.ts           # ✅ Built: screenshots + @axe-core/playwright, 4 themes × light/Warm Dark × phone/laptop
│   └── support/                     # ✅ Demo session seeding, route matrix, dark-mode light-surface probe, REPORT.md writer
├── evals/
│   ├── categorization-eval.ts       # 50+ PH/Taglish expense accuracy eval
│   ├── song-accuracy-eval.ts        # 50 EN/TL/Taglish diary note song eval
│   └── huawei-screenshot-eval.ts    # Sample Huawei Health sleep screenshots Vision extraction eval
└── fixtures/
    ├── sample-expenses-ph.json
    ├── sample-sms-messages.json
    ├── sample-diary-notes.json
    └── sample-energy-weeks.json
```

---

## 3. Critical Flow Verification Specs

1. **Cross-User RLS & SPI Isolation (Mandatory CI Gate):** Seed `userA` and `userB` across Finances, Planner (`tasks`, `habits`, `goals`), Energy & Cycle (`daily_energy_logs`, `cycle_logs`), and Keepsakes (`diary_entries`, `memories` bucket). Assert `userA` receives zero rows/access to `userB` AND zero direct access to `notes_security` or `health_integrations`.
2. **Sunday Reset Unaccomplished Preservation & Timing Safety:** Seed 5 tasks (3 Done, 2 Incomplete). Run `POST /api/v1/reviews/sunday-reset/complete` at Sunday 15:00 PHT moving 1 to next week and archiving 1, then log a Sunday 20:00 PHT expense. Assert `weekly_reviews.unaccomplished_items` records both tasks with dispositions AND Sunday evening's expense still counts in the ending week before Monday `00:00` rollover.
3. **Diary Separation & One-Way Mood Isolation:** Verify `Planner → Today` and `Keepsakes → Bookshelf` require NO Diary PIN, `Keepsakes → Diary 🔒` enforces `NotesPinGate` (`423` on bypass), and logging a Diary mood NEVER appears in `Energy & Cycle → Mood & Patterns` or `Overview`.
4. **Bookshelf 5-Photo Cap & EXIF Strip:** Upload 5 WebP photos for `2026-10-12` → succeed; attempt 6th photo for same date → server rejects `422 DAILY_PHOTO_LIMIT_REACHED`; verify stored WebP contains zero EXIF GPS bytes.

---

## 4. Coverage Targets & Commands

| Scope | Target |
|---|---|
| `src/domain/*` (money, dates, budget, savings, debt, checklist, habits, cycle, energy) | **>= 90%** |
| Security & Crypto (`crypto.ts`, `pin.ts`, `authJwt.ts`, `smsParser.ts`, `imageCompression.ts`) | **>= 90%** |
| RLS Isolation (`rls-isolation.test.ts`) | **100%** of `public.*` tables & Storage buckets |
| `server/routes/*` | **>= 80%** |

**Target Scripts (`package.json`):**
- `npm run test` (`vitest run tests/unit`)
- `npm run test:integration` (`vitest run tests/integration`)
- `npm run test:e2e` (`playwright test`)
- `npm run test:evals`
- `npm run typecheck` (`tsc --noEmit`)
- `npm run lint` (`eslint .`)
- `npm run format:check` (`prettier --check .`)
- `npm run build` (`tsc --noEmit && vite build`)

### 4.1 Theme × Accessibility Matrix (`tests/e2e/theme-a11y.spec.ts`)

Runs the web app alone on the Vite dev server in local Demo Mode (`ADR-011`: `VITE_ENABLE_DEMO_MODE=true`, Supabase vars blanked), so it needs no secrets and never touches the Render build/start contract. `Date` is fixed to Wed 16 Dec 2026 09:00 Asia/Manila and motion is reduced so screenshots are comparable between runs. Don't use Playwright's `page.clock` here: it also replaces `performance.now()`, which delays the fade-ins by seconds, so axe skips the cards that are still invisible. Each cell waits until fade-ins settle before the screenshot and axe.

| Command | Matrix |
|---|---|
| `npm run test:e2e` | 8 spaces (default tab) × 4 themes × light + Warm Dark × phone (390×844) + laptop (1440×900) = 128 cells |
| `npm run test:e2e:all-tabs` | Every space and sub-tab (19 routes) × same matrix = 304 cells. Routes come from `SPACE_SUB_TABS` in `apps/web/src/lib/spaceRoutes.ts`, so new spaces and tabs are covered automatically |
| `npm run audit:colors` | Static list of `bg-white`, raw gray and hex colours in `apps/web/src`, marking which the dark-mode bridge in `index.css` already remaps |

Each cell saves a full-page screenshot and runs axe with `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`. Critical/serious findings fail the cell (soft assertion, so every cell still runs). In Warm Dark Mode it also lists surfaces that still paint near-white (report only). Output:

- `test-results/theme-a11y/REPORT.md`: rules grouped across the matrix, colour-contrast nodes per theme, light surfaces left in dark mode.
- `test-results/theme-a11y/screenshots/<viewport>/<theme>--<mode>/<route>.png`
- `test-results/hardcoded-colors.md` (from `audit:colors`)

First run: `npx playwright install chromium`, or set `PLAYWRIGHT_CHROMIUM_PATH` to an existing Chromium. Not yet a required CI gate: it becomes one once the matrix is green.

---

## 5. Definition of Done

No PR merges until unit tests, integration + RLS tests, affected E2E tests, typecheck, lint, formatting, and production build all pass cleanly with zero regressions.
