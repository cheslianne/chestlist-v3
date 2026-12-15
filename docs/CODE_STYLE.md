# Code Style & Conventions

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Last Updated:** 2026-12-15

Defines coding standards across `packages/domain/`, `apps/web/`, `apps/api/`, and `supabase/` aligned with `.claude/skills/clean-code` and `.claude/skills/react-best-practices`.

---

## 1. General Principles

- **Readable and explicit over clever:** Prefer early returns, descriptive names, and small single-purpose modules.
- **Pure domain math first:** All calculations — PHP centavos (`money.ts`), `Asia/Manila` dates & Sunday Reset (`dates.ts`), budget limits (`budget.ts`), savings pace (`savings.ts`), debt status (`debt.ts`), checklist mascot (`checklist.ts`), habit streaks & 5-stage tree (`habits.ts`), menstrual cycle phases (`cycle.ts`), energy capacity (`energy.ts`), and shared Zod contracts (`financeContracts.ts`) — live in `packages/domain/src/` (`@chestlist/domain`) with **zero I/O**.
- **Anti-AI-Slop UI Discipline (`ADR-016`):** Follow editorial minimalist styling using CSS variables — no neon gradients, no glow blobs, no sparkle-spam icons, no copied third-party layouts.
- **Smallest correct diff:** Never refactor unrelated files outside the approved plan.
- **Strict TypeScript:** Avoid `any`; use `unknown` + Zod inference or type guards.

---

## 2. Naming Conventions

| Artifact | Convention | Examples |
|---|---|---|
| React Views, Layouts & Components | `PascalCase.tsx` | `VerticalSidebar.tsx`, `ModuleTabs.tsx`, `EnergyCycleDashboard.tsx`, `HabitTree.tsx` |
| Hooks | `useCamelCase.ts` | `useFinances.ts`, `useTheme.ts`, `useDiscreteMode.ts`, `useNotesLock.ts`, `useSundayReset.ts` |
| Pure Domain & Server Modules | `camelCase.ts` | `money.ts`, `financeContracts.ts`, `cycle.ts`, `energy.ts`, `habits.ts`, `huaweiHealth.ts` |
| Monetary Identifiers | Suffix `Centavos` | `amountCentavos`, `weeklyBudgetCentavos`, `limit_centavos` |
| Duration Identifiers | Explicit Unit Suffix | `sleepMinutes`, `durationSeconds`, `startMinute`, `endMinute` |
| Constants | `UPPER_SNAKE_CASE` | `CATEGORY_WARNING_THRESHOLD_PERCENT`, `MAX_BOOKSHELF_PHOTOS_PER_DAY` |
| DB Tables & Columns | `snake_case` | `weekly_reviews`, `daily_energy_logs`, `memory_photos` |
| API Routes | `kebab-case`, plural nouns | `/api/v1/finances/snapshot`, `/api/v1/reviews/sunday-reset`, `/api/v1/energy-cycle/day-plan` |
| Migrations | `YYYYMMDDHHMMSS_snake_case.sql` | `20261215000200_atomic_finance_rpcs.sql` |

---

## 3. Folder Structure Rules

- **`packages/domain/src/` (`@chestlist/domain`):** Pure TypeScript calculators, shared types, and Zod contracts (zero React/DOM/fetch/localStorage/Supabase/Hono/Express imports — enforced by ESLint).
- **`apps/web/src/layout/`:** Shell components (`AppShell.tsx`, `VerticalSidebar.tsx`, `ModuleTabs.tsx`, `MobileCapsuleDock.tsx`).
- **`apps/web/src/views/<space>/`:** Organized by the **5 cohesive UI spaces** (`overview`, `planner`, `energy-cycle`, `finances`, `keepsakes`, plus `auth`). Each space renders its horizontal sub-tabs cleanly above the workspace (`ADR-025`).
- **`apps/web/src/components/ui/` & `apps/web/src/components/`:** `shadcn/ui` (Radix) + `Animate UI` Stitch-styled primitives, shared charts, modals, circular medallions, and original SVG illustrations (`DailyCompanion`, `HabitTree`, `ContainerIllustration`).
- **`apps/web/src/services/` & `apps/web/src/hooks/`:** Focused typed Hono RPC clients (`hc<AppType>`) and TanStack Query hooks replacing the legacy `apps/web/src/api.ts` monolith (`ADR-012`, `ADR-043`).
- **`apps/api/src/` (`@chestlist/api`):** Hono v4 core (`hono/`), Express strangler routes (`routes/`), middleware, Zod validators, crypto/PIN service, Gemini client, music adapter, `.ics` parser, Huawei Health client, and type-only RPC entrypoint (`rpc.ts`).

---

## 4. Import Ordering & Banned Imports

Order imports with a blank line between groups:
1. Node built-ins (`node:crypto`, `node:path`) — server only
2. External packages (`react`, `hono`, `express`, `zod`, `@tanstack/react-query`, `lucide-react`, `@google/genai`)
3. Shared workspace domain & RPC types (`@chestlist/domain/*`, `type { AppType } from '@chestlist/api/rpc'`)
4. Services / hooks / lib (`../services/finances`, `../lib/rpc`)
5. Relative UI components (`./EnergySlider`, `./ModuleTabs`)
6. CSS / assets (`./index.css`)

**Banned Imports:**
- `apps/web/src/views/*` and `apps/web/src/components/*` MUST NOT import `supabase` directly.
- `packages/domain/src/*` MUST NOT import React, browser globals, `supabase`, `hono`, `express`, `apps/api`, or `fetch`.
- `apps/web/*` MUST ONLY import **types** from `@chestlist/api/rpc` — never runtime code from `apps/api/src/*` or server-only secrets.

---

## 5. React Component & Function Conventions

- **Single Responsibility:** Split components exceeding ~300 lines into clean sub-components.
- **Theme Token Discipline (`ADR-025`):** Always use Stitch CSS custom properties (`var(--c-canvas)`, `var(--c-card)`, `var(--c-primary)`, `var(--c-primary-btn)`, `var(--c-secondary)`, `var(--c-tertiary)`, `var(--c-border)`, `.tabular-numbers`) so all **5 Stitch Light Themes** (and Phase D Warm Dark Mode) work automatically with zero hardcoded hexes.
- **Accessible Interactive Controls:** Modals (`role="dialog"`, `aria-modal="true"`, Escape close, focus return), Tabs (`role="tablist"`, `role="tab"`, `aria-selected`), Energy selector (`role="radiogroup"`), Progress bars (`role="progressbar"`).
- **No Double-Writes:** Disable mutation buttons while pending and send `Idempotency-Key` on money-creating calls.
- **Focused Functions:** Aim for `<= 40–50` lines; annotate non-obvious business rules with rule IDs (`// R-43: cycle phase day calculation`).

---

## 6. Error Handling, Comments, Logging & Tooling

- **Errors:** Use `UserSafeError` / `FinanceRpcError` (frontend) and `AppError` / `FinanceDomainError` (backend). Never leak stack traces, Postgres errors, or secrets; never swallow exceptions silently.
- **Comments:** Explain *why* (invariants, Manila timezone edges, RA 10173 privacy boundaries), never *what*.
- **Logging:** Structured `[Chestlist][Module]` objects. Never log secrets, PINs, diary text, cycle dates/notes, sleep biometrics, or photo captions.
- **Tooling:** TypeScript (`npm run typecheck` + `npm run typecheck:strict` enforcing `"strict": true` on `packages/domain`, `apps/api`, `apps/web/src/services`, and `tests`), ESLint 9 (`react-hooks`), Prettier (`2` spaces, single quotes, trailing commas ES5, `100` char width).

---

## 7. Do & Don't

**Do:**
- Keep `Asia/Manila` local calendar dates centralized in `packages/domain/src/dates.ts` (never raw UTC `toISOString().slice(0, 10)`).
- Keep Checklist unlocked in `Planner` and Diary strictly separated behind the PIN gate (`ADR-013`).
- Compress and EXIF-strip all uploaded Bookshelf/Vision photos before uploading to private Storage (`R-47`).
- Respect `@media (prefers-reduced-motion: reduce)` on every animation.

**Don't:**
- **Never** use floating-point math for PHP currency.
- **Never** add Workout sets/reps or Meal calorie tracking unless explicitly promoted from `ROADMAP.md` → `DEFERRED` (`ADR-019`).
- **Never** copy third-party reference screenshot layouts or branding verbatim (`ADR-015`, `ADR-016`).
- **Never** add fake testimonials, bank-sync claims, background audio/radio, or medical advice wording.
