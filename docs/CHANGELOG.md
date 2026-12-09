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
- Reconciled all v1 PRD vs. v3 codebase conflicts (`C1`–`C18`, `ADR-001`–`ADR-025`) and documented P0 security & schema drift remediation tasks.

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
