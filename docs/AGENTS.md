# AI Coding Agent Instructions (AGENTS.md)

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Last Updated:** 2026-12-22

Mandatory operating instructions for every AI coding agent working in `chestlist-v3`.

---

## 1. Project Context

- **Project:** Chestlist (`chestlist-v3`)
- **Purpose:** A calm, warm matte minimalist personal finance and life operating system for Filipino students and young professionals (personal-first + close-friends rollout in `chestlist-v3`) organized into **8 spaces** (`ADR-025`, extended by `ADR-064`): **Overview** (Unified Home + Week Strip + Sunday Reset + unaccomplished history + Discrete Mode), **Planner** (`Today` unlocked Checklist & Companion + Phase D compact optional Focus Timer · `Calendar` with quiet Finance markers & `.ics` import · `Habits` Growing Tree & Daily Forest · `Goals` 6-Area Life Compass & Word of the Year), **Energy & Cycle** (`Dashboard` unified Sleep + Energy + opt-in Menstrual Cycle + Huawei Smartwatch sync · `Mood & Patterns` + Gemini Day Coach), **Finances** (`Budget` · `Savings` · `Debt & Wallet`), **Keepsakes** (`Diary 🔒` PIN-locked, separate from Checklist · `Bookshelf` · `Achievements`), **Library** (books, pages, quotes), **Learning** (courses, modules, study time) and **Bucket list**. Planner also has `Meals`, Energy & Cycle has `Trackers`, Finances has `Cravings`.
- **Stack:** `npm workspaces` monorepo (`packages/domain`, `apps/api`, `apps/web`) — React 19 + Vite 8 + Tailwind CSS v4 + TanStack Query + Hono RPC (`hc<AppType>`) + `@fontsource/fraunces` (titles) + `@fontsource/poppins` (everything else) + `@fontsource/patrick-hand` (her own words) + `shadcn/ui` (Radix) + `Animate UI` (`motion` v12) + `lucide-react` + Hono v4 (100%, Express removed in `ADR-043` Phase 2C) + Zod v4 + Scalar OpenAPI 3.1 + Supabase (PostgreSQL + Auth + RLS + `SECURITY INVOKER` PL/pgSQL RPCs + Private Storage) + Groq (main AI) + Google Gemini (`@google/genai`, backup).

---

## 2. Source of Truth (`/docs`)

Before any non-trivial code change, inspect the relevant files inside `/docs`. Never contradict them without surfacing the conflict first:
- Product & Decisions: [`PRD.md`](PRD.md), [`DECISIONS.md`](DECISIONS.md), [`ROADMAP.md`](ROADMAP.md)
- Visual & UX: [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md), [`UX_FLOWS.md`](UX_FLOWS.md)
- Engineering & Contracts: [`ARCHITECTURE.md`](ARCHITECTURE.md), [`DATABASE.md`](DATABASE.md), [`API.md`](API.md), [`CODE_STYLE.md`](CODE_STYLE.md), [`ERROR_HANDLING.md`](ERROR_HANDLING.md)
- Security, Quality & Ops: [`SECURITY.md`](SECURITY.md), [`TESTING.md`](TESTING.md), [`ENVIRONMENT.md`](ENVIRONMENT.md), [`OBSERVABILITY.md`](OBSERVABILITY.md), [`DEPLOYMENT.md`](DEPLOYMENT.md), [`CHANGELOG.md`](CHANGELOG.md)

---

## 3. Non-Negotiable Ground Rules

1. **Integer centavos only (`R-1`–`R-5`):** Never store or sum floating-point PHP currency. All totals are derived from real ledger records (`R-36`).
2. **Sidebar Spaces + Horizontal Sub-Tabs + Mobile Capsule Dock (`ADR-023`, `ADR-025`, `ADR-064`):** The sidebar has **8 spaces** (`Overview`, `Planner`, `Energy & Cycle`, `Finances`, `Keepsakes`, `Library`, `Learning`, `Bucket list`) and the **Discrete Mode** eye toggle. The phone dock keeps the first five (`DOCK_SPACES`). Do NOT add another space or sub-tab without the user asking, and do NOT re-introduce Global Quick Capture (`Cmd+K`) or a Mobile "More" drawer.
3. **Separate Checklist from PIN-Locked Diary & One-Way Mood Privacy (`ADR-013`, `ADR-021`):** Daily Checklist & Companion live unlocked inside `Planner → Today`; `Keepsakes → Diary 🔒` stays strictly private behind the server-verified 4-digit PIN and NEVER leaks moods or text to unlocked views.
4. **Sunday Reset + Unaccomplished History & Timing Safety (`ADR-014`, `R-38`, `R-39`):** Sunday Reset can run anytime Sunday while Finance week cutoff strictly finalizes at Sunday `23:59:59 Asia/Manila`; never silently discard unaccomplished tasks — persist immutable `weekly_reviews` snapshots.
5. **Approved Design System (`ADR-016`, `ADR-049`, `ADR-063`):** Use the **4 light themes** (`Blush & Espresso` default, `Pistachio Cream`, `Honeybee Amber`, `Sakura Blossom`; `ADR-049`), each with Warm Dark, WCAG AA `--c-primary-btn` contrast, Fraunces (`.font-display`) for page and card titles, Poppins (`600/700/800`) for the rest, `shadcn/ui` + `Animate UI`, and zero neon gradients, glow blobs, sparkle-spam or all-caps labels. **App text is English only.**
6. **Unified `Energy & Cycle` Space & RA 10173 SPI (`ADR-020`):** Sleep, Energy Slider, and Menstrual Cycle Phases live together in `Energy & Cycle` (`Dashboard` + `Mood & Patterns`). Cycle & biometric sleep data require opt-in consent, strict RLS, zero logging of raw values, and non-medical disclaimers.
7. **Deferred Scope Guard (`ADR-019`):** Do NOT build Workout sets/reps or Meal calorie tracking unless explicitly promoted from `ROADMAP.md` → `DEFERRED`.
8. **Server-Side Secrets, Encryption & AI (`ADR-006`, `ADR-018`):** Never expose `GEMINI_API_KEY`, `DIARY_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `HUAWEI_CLIENT_SECRET`, or PIN hashes to the browser. Never save raw Huawei screenshots or raw pasted SMS text.
9. **Bookshelf Media Discipline (`ADR-017`, `R-47`):** Unlocked `Keepsakes → Bookshelf` sub-tab (Phase E), max 5 photos/day, client-compressed WebP (`<= 500 KB`), EXIF GPS stripped, private Storage signed URLs only.
10. **Manual Accounts Only (`C4`), Truthful Copy (`C2`), No Background Audio (`C6`), Unified `80%/100%` Category Threshold (`ADR-003`), `Asia/Manila` Dates.**
11. **Do not bloat `apps/web/src/api.ts`:** Add pure calculators & Zod contracts in `packages/domain/src/`, typed RPC clients & TanStack Query hooks in `apps/web/src/services/` & `apps/web/src/hooks/`, and trusted Hono routes in `apps/api/src/hono/`.

---

## 4. Existing `.claude/` Agents & Skills Coordination

- **Root Entrypoints:** `CLAUDE.md` auto-loads these rules; `DESIGN.md` mirrors Chestlist's theme tokens for cross-agent design workflows.
- **`.claude/agents/code-reviewer.md`:** Run after every feature implementation to audit security, SPI compliance, architecture, and clean code against `/docs`.
- **`.claude/agents/ui-designer.md` & `screenshot-ui-analyzer.md`:** Pair with `DESIGN.md`, [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md), and [`UX_FLOWS.md`](UX_FLOWS.md) to keep every view faithful to the approved design system.
- **`.claude/skills/`:** Use `chestlist-stitch-guard`, `chestlist-ux-voice`, `clean-code`, `react-best-practices`, `supabase-postgres-best-practices`, `vulnerability-scanner`, `accessibility-auditor`, `web-design-guidelines`, `tailwind-patterns`, `webapp-testing`, and `senior-prompt-engineer` when working in their respective domains.

---

## 5. Planning, Implementation & Validation Protocol

- **Before Coding:** Inspect relevant `/docs` + existing code → identify affected files, migrations, RLS policies, security/SPI impacts, and required tests → present a concise plan.
- **During Coding:** Make the smallest correct change; reuse Stitch CSS variables (`--c-*`) and `shadcn/ui` + `Animate UI` components; enable RLS on every new table/bucket; maintain WCAG 2.1 AA across all 4 themes in light and Warm Dark.
- **After Coding:** Run `typecheck`, `lint`, `test`, `test:integration`, and `build`; inspect `git diff`; check Desktop (`1440px`) + Mobile (`390px`); update affected `/docs/*.md` files in the same PR.
- **Conflict Handling:** If requirements conflict or are underspecified, stop and ask — never guess.

---

## 6. Documentation Sync Matrix

| Change Made | Update Required |
|---|---|
| Feature scope, business rule (`R-1`–`R-50`), non-goals | [`PRD.md`](PRD.md) |
| Navigation, user flows, loading/empty/error states | [`UX_FLOWS.md`](UX_FLOWS.md) |
| Themes, fonts, layout, components, motion | [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md) |
| System topology, module layout, external adapters | [`ARCHITECTURE.md`](ARCHITECTURE.md) |
| Tables, columns, RLS, Storage buckets, migrations | [`DATABASE.md`](DATABASE.md) |
| Hono `/api/v1/*` routes, payloads, webhooks | [`API.md`](API.md) |
| Auth, PIN/encryption, RA 10173 SPI, upload security | [`SECURITY.md`](SECURITY.md) |
| Naming, folder rules, lint/format conventions | [`CODE_STYLE.md`](CODE_STYLE.md) |
| Test suites, coverage, CI gates | [`TESTING.md`](TESTING.md) |
| Env vars or secret setup | [`ENVIRONMENT.md`](ENVIRONMENT.md) |
| Error codes, fallbacks, microcopy | [`ERROR_HANDLING.md`](ERROR_HANDLING.md) |
| Logging, redaction, SLOs, alerts | [`OBSERVABILITY.md`](OBSERVABILITY.md) |
| CI/CD, cron jobs, Storage buckets, rollback | [`DEPLOYMENT.md`](DEPLOYMENT.md) |
| Product/architecture tradeoffs | [`DECISIONS.md`](DECISIONS.md) |
| Phase priority or deferred items | [`ROADMAP.md`](ROADMAP.md) |
| Notable changes & releases | [`CHANGELOG.md`](CHANGELOG.md) |
