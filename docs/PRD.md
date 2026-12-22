# Product Requirements Document (PRD)

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Version:** 4.0 (Finance + Planner + Energy & Cycle + Keepsakes + Library + Learning + Bucket list)
**Last Updated:** 2026-12-22
**Status:** Phases A–F live; launch January 1, 2027

---

## 1. Product Overview

**Product Name:**
Chestlist

**One-Line Description:**
A calm, modern minimalist personal finance and life operating system for Filipino students and young professionals — uniting weekly budgeting, savings goals, debt reminders, and manual wallet tracking with an energy- & cycle-aware planner, growing habit forest, 6-area life goals & compass, PIN-locked private diary, monthly photo bookshelf, reading, courses and a bucket list across 8 spaces.

**Name Meaning:**
"Chest" (a quiet keepsake vault for your money, thoughts, and memories) + "list" (everything structured cleanly without clutter).

**Product Type:**
Personal Finance & Life Operating System Web Application (B2C SaaS / Personal Workspace)

**Primary Platform:**
Responsive Web Application — Desktop-first (`1440px`) with collapsible left vertical sidebar + horizontal module sub-tabs, adapting cleanly to Tablet (`834px`) and Mobile (`390px`) with a Stitch floating 5-icon capsule dock (zero overflow drawer).

**Currency, Timezone & Voice:**
- **Currency:** Philippine Pesos (`₱` / `PHP`) only — stored strictly as **integer centavos** (`BIGINT`), never floating point.
- **Timezone:** Default `Asia/Manila` (UTC+8, no DST). **Sunday** is official Reset & Reflection Day (`ADR-014`).
- **Voice:** Clear, warm, non-punitive **English only** in the app.

---

## 2. Problem

**What problem are we solving?**
Filipino students and young professionals split their everyday lives across 5–6 disconnected tools: finance spreadsheets, paper/Notion planners, habit apps, period trackers, Huawei Health smartwatch data, Notes apps for diaries, and camera rolls full of unorganized monthly memories. Worse, traditional productivity tools ignore human energy, sleep, and menstrual cycle phases — creating guilt when low-energy days don't match aggressive to-do lists.

**Why does this problem matter?**
Finances, energy, sleep, habits, academic/career deadlines, and emotional headspace directly influence each other. Having one calm, trustworthy system that respects low-energy days, preserves unaccomplished tasks without guilt on Sunday Reset, and keeps money mathematically accurate builds sustainable consistency.

**How are users solving this today?**
- Rigid 18-tab Google Sheets / Notion templates that break on mobile and require manual upkeep.
- Separate finance trackers, habit apps, period apps, and smartwatch apps that never share patterns.
- Camera rolls and chaotic Notes folders with no sense of closure or reflection at month's end.

---

## 3. Goal

**Primary Goal:**
Deliver one quiet, warm matte minimalist workspace where **money, time, habits, energy/sleep/cycle rhythm, long-term goals, private reflections, and monthly memories** reinforce one another — with AI assisting calmly on user confirmation, never overriding human judgment.

**Secondary Goals:**
- Keep every peso across accounts, budgets, savings, and debts 100% reconciled from a single ledger (`R-36`).
- Connect sleep, daily energy, menstrual cycle phases, and Huawei smartwatch patterns to realistic, non-punitive daily planning.
- Keep user trust non-negotiable: zero bank logins, zero OTP storage, strict RA 10173 protection for health/cycle/diary data, zero fake social proof, and zero "AI-slop" visual clutter.

---

## 4. Target Users

### User Type 1 — Filipino Student / Early-Career Builder ("Ches")
- **Description:** 19–25 years old, wears a Huawei smartwatch, juggles classes/capstone/work, tracks PHP allowance/income across BPI/GCash/Maya/Alkansya, wants a calm visual planner + habit forest + cycle-aware daily pace + private diary + monthly photo dump bookshelf.
- **Needs:**
  - Sunday Reset ritual showing what was accomplished AND what went unaccomplished so nothing falls through the cracks.
  - Energy & sleep-aware daily schedule recommendations rather than guilt-inducing overdue lists.
  - Separate daily Checklist/Tasks (fast, unlocked) vs. Private Diary (PIN-locked).
  - Clean, modern aesthetic that doesn't feel generic or overly busy.

### User Type 2 — Filipino Young Professional
- **Description:** 23–30 years old managing digital banks (GoTyme, Maya), traditional banks (BPI, UnionBank), PayLater/loans, multi-week projects, yearly life goals across 6 life areas, and sustainable wellness habits.
- **Needs:**
  - Multi-account manual wallet with 7-day staleness prompts and paste/CSV import.
  - Connected Today/Calendar/Habits/Goals planner & project tracker.
  - Full data ownership (JSON/CSV export, Calm Reset, 30-day account deletion).

---

## 5. Navigation Architecture — 8 Spaces (`ADR-025`, extended by `ADR-064`)

Chestlist uses a **collapsible Left Vertical Sidebar** on desktop and a **Stitch Floating 5-Icon Capsule Dock** on mobile. The sidebar has **8 spaces**; the dock keeps the first five for now (zero mobile overflow drawer, zero Global Quick Capture bar). Inside each Space, a **horizontal sub-tab bar** sits directly above the workspace:

| # | Vertical Space | Horizontal Sub-Tabs Inside Space | Lock Status |
|---|---|---|---|
| 1 | **Overview** | Unified Home Dashboard (7-day interactive Week Strip, Sunday Reset modal, Energy & Cycle check-in + Daily Guidance, Top Priorities with inline add, Habit Tree 1-tap bloom, Money Pulse hover chart + Alkansya deposit) | Unlocked |
| 2 | **Planner** | `Today` *(Unlocked Checklist + 5-State Companion + Hydration + Phase D compact optional Focus Timer)* · `Calendar` *(Weekly/Monthly + toggleable Finance due dates + Tasks/Projects + Phase D `.ics` import)* · `Habits` *(12 Monthly Grids + 5-Stage Growing Habit Tree + Daily Forest + W/M/Y + Yearly)* · `Goals` *(6 Areas of Life Compass + Monthly/Yearly Goals + Word of the Year)* · `Meals` *(weekly meals + grocery list + receipt scan, `ADR-063`)* | Unlocked |
| 3 | **Energy & Cycle** | `Dashboard` *(Sleep + Huawei Health screenshot OCR / MacroDroid / Cloud REST API + Energy Arc Scrubber + opt-in 4-phase Cycle strip)* · `Mood & Patterns` *(10 Moods & Weather with one-way Diary pre-fill + 14–60 day AI Patterns)* · `Trackers` *(year in pixels, `ADR-030`)* | Unlocked (SPI-protected) |
| 4 | **Finances** | `Budget` *(Weekly PHP centavos budget, Sunday 23:59 Manila cutoff, 80%/100% alerts, Ledger + Record Expense)* · `Savings` *(Alkansya jars)* · `Debt & Wallet` *(Combined Obligations + Manual Wallets, `last4` max)* · `Cravings` *(wanted items → resisted or bought, `ADR-031`)* | Unlocked |
| 5 | **Keepsakes** | `Diary 🔒` *(Server PIN-locked AES-256-GCM Journal + Emotional Weather + spinning vinyl visual tag)* · `Bookshelf` *(Phase E Unlocked 3D Monthly Photo Bookshelf + Calendar frames, up to 5 WebP photos/day)* · `Achievements` *(trophies with a proof link or photo)* | Split (`Diary 🔒` Locked / `Bookshelf` Unlocked) |
| 6 | **Library** | No sub-tabs: reading now, book search, genres, pages per day, quotes, reviews, yearly goal (`ADR-064`, `ADR-065`) | Unlocked |
| 7 | **Learning** | No sub-tabs: courses as cards or a table, modules, study minutes (`ADR-064`) | Unlocked |
| 8 | **Bucket list** | No sub-tabs: category, year, cost, optional savings jar, photo when done (`ADR-064`) | Unlocked |

**Global Utility Controls:**
- **Discrete Mode (`ADR-023`):** One-click eye toggle in the sidebar footer (and mobile header) masking exact `₱` balances (`₱••••`) and showing `"Rest day · Gentle pace"` instead of explicit cycle phase text on `Overview` for public/school screens.
- **Themes (`ADR-049`, `ADR-063`):** **4 light themes** (`Blush & Espresso` default, `Pistachio Cream`, `Honeybee Amber`, `Sakura Blossom`; `ADR-049`), each with Warm Dark. Titles use Fraunces, everything else Poppins, and her own words Patrick Hand. *(Sand & Terracotta retired; Global Quick Capture explicitly removed.)*

---

## 6. Core Features & Business Rules (`R-1` to `R-50`)

> **Authoritative Business Rules:** Rules `R-1`–`R-50` govern all domain math, APIs, and UI views. Never contradict them.

### Module 1 — Identity, Onboarding & Overview Dashboard
- **Auth & Onboarding:** Real Supabase Auth (email/password, Google/Apple OAuth, password reset) + guided onboarding (account, spending style + starter Alkansya `cash_stash` account, optional starter bank/e-wallet, theme picker with 4 themes defaulting to **Blush & Espresso**, optional Diary PIN, optional Cycle tracking opt-in). Built for **personal use first + close-friends beta (`1–20` users)** with multi-tenant RLS ready for optional future growth (`ADR-024`).
- **Overview Dashboard:** Single calm page uniting:
  - Greeting, `Asia/Manila` date, interactive 7-day Week Strip, and conditional **Sunday Reset** prompt (`R-38`).
  - Quick **Energy & Cycle strip** (last night's sleep, today's Energy slider, current Cycle phase caption or Discrete Mode copy, 1-tap `"Plan my day"` AI suggestion).
  - **Today's Top Priorities** with inline add + Checklist companion progress + Habit Tree 1-tap bloom.
  - **Money Pulse card** (`R-36` computed totals: Weekly Budget Left, 7-day hover spend chart, 3-track pulse, Alkansya deposit trigger, and conditional 3-day debt reminder banner).

### Module 2 — Sunday Reset & Weekly History (`R-38`, `R-39` — `ADR-014`)
- **R-38 (Sunday Reset Day & Timing Safety):** Every Sunday is designated **Reset & Reflection Day** (`Asia/Manila`). The user can run the Sunday Reset Ritual **anytime on Sunday** without prematurely cutting off Sunday evening expenses (automatic Finance week cutoff strictly finalizes at Sunday `23:59:59` → Monday `00:00`):
  1. **Unaccomplished Tasks & Goals:** Lists every task/priority not marked `Done` that week, letting the user choose per item: `"Carry to next week"`, `"Move to Inbox"`, or `"Archive / Let go"`.
  2. **Habits & Energy Recap:** Weekly habit completion %, best habit, average sleep hours, mood distribution, and energy trend.
  3. **Finance Weekly Recap (`R-9`):** Total spent (`₱X`), closing total across accounts (`₱Y`), category donut, and next week's budget confirmation (no carryover `R-8`).
  4. **Next Week Intentions:** Set Top Focus and key blocks for the upcoming week.
- **R-39 (Immutable Weekly History):** Persists a `weekly_reviews` record containing completed count, **unaccomplished item snapshots** (including user disposition), habit completion rate, average sleep, top mood, and finance totals so past weeks remain browsable anytime.

### Module 3 — Planner: Today, Calendar, Habits & Goals (`ADR-015`, `ADR-019`, `ADR-022`, `ADR-025`)
- **Checklist Separated from Diary:** Daily tasks & checklists live unlocked in `Planner → Today`, keeping the original **5-state Daily Companion** (`0%` Sleepy, `25%` Waving, `50%` Walking, `75%` Running, `100%` Crowned; `R-27`, `R-28`).
- **`Today` Sub-Tab (Default inside `Planner`):** Inline add task, custom color-coded **Time Blocks**, **Top 3 Priorities** + checklist, **Daily Affirmation**, **Hydration Tracker** (clickable filling cups), **Daily Notes & End-of-Day Reflection** (Win, Gratitude, Tomorrow's Plan), and *(Phase D)* a **compact optional Focus Timer** (`Start / Pause / Reset`) + calm Planned vs. Actual reflection.
- **`Calendar` Sub-Tab (`R-49`):** Switchable Weekly & Monthly views (Sunday marked Reset Day), 4 priority buckets (`Very High`, `High`, `Medium`, `Low`), **Smart Queues & Projects** (`Today`, `Yesterday`, `Overdue`, `Inbox`, Project Manager), optional toggleable soft markers for **Finances Debt due dates & Savings goal deadlines** (`ADR-022`), and *(Phase D)* lightweight **`.ics` timetable import**.
- **`Habits` Sub-Tab (`R-40`–`R-42`, Phase C):**
  - 12 Monthly Habit Trackers (up to 15 daily habits/mo, 1-click ticking), Weekly (Weeks 1–5 + ring), Monthly (up to 16 + Monthly Learning & Reflection), and Yearly (up to 15) habits.
  - **R-40 (Growing Habit Tree & Daily Forest):** 5-stage botanical tree (`0%` Seed, `1–39%` Sprout, `40–69%` Sapling, `70–99%` Budding, `100%` Full Bloom) beside today's habits + mini tree under each day of the monthly bar chart.
  - **R-41 & R-42:** Goal-based weekly streaks, optional habit time tracking, momentum rings, Top Habits, Best Week, archive, and self-updating **Yearly Dashboard** view.
- **`Goals` Sub-Tab (Phase C):**
  - **6 Areas of Life Compass:** `Finances`, `Career / School`, `Personal Growth`, `Health & Wellness`, `Relationships`, `Home` with Board/Table views (`Current Reality`, `Ideal Vision`, `Non-Negotiables`, `Challenges`, `Opportunities`).
  - **Monthly/Yearly Goals & Sub-Goals**, 6-area progress bars, status donut, **Word of the Year**, and **Yearly Focus**. *(Standalone Vision Board tab removed per `ADR-025`; visual memories live in `Keepsakes → Bookshelf`.)*
- **Explicitly Deferred (`ADR-019`):** Detailed Workout sets/weight/reps and Meal calorie logs.

### Module 4 — Energy & Cycle: Sleep, Energy, Menstrual Cycle, Mood & AI Coach (`R-43`–`R-46`, `R-50`)
Unified inside ONE vertical Space (**Energy & Cycle**) with horizontal sub-tabs `Dashboard` and `Mood & Patterns`:
- **`Dashboard` Sub-Tab:** Sleep Log & color-coded quality guide (`< 5.5h`, `5.5–6.9h`, `7.0–9.0h`, `> 9.0h`), interactive **Energy Arc Scrubber** (`Rest`, `30%`, `50%`, `100%`), **opt-in Menstrual Cycle Tracking** (`R-43`: period start/end, `20–45` day cycle / `2–10` day period settings, computed `Menstrual / Follicular / Ovulatory / Luteal` phases, predicted next period, non-medical disclaimer), and **3-Tier Huawei Smartwatch Sync (`R-44`, `ADR-018`)**:
  - *Tier 1 (Phase B — Immediate):* Manual entry OR `"Import Huawei Health Screenshot"` via server-side Gemini Vision (extracts total sleep, stages, bedtime/wake-up, sleep score; screenshot discarded immediately).
  - *Tier 2 (Phase D — Infinix Android Automation):* Authenticated webhook (`POST /api/v1/energy-cycle/health-sync`) for **MacroDroid / Tasker**.
  - *Tier 3 (Phase F — Direct Cloud OAuth):* Huawei Health Kit Cloud REST API OAuth 2.0 (Developer Sandbox/Personal Mode first).
- **`Mood & Patterns` Sub-Tab (`R-45`, `R-46`, `R-50`):**
  - **R-50 (One-Way Mood Privacy Boundary — `ADR-021`):** 10 canonical moods + weather picker + monthly Mood & Weather donut charts + reflection notes. Mood logged here may gently pre-fill a suggestion in `Keepsakes → Diary 🔒`, while PIN-locked `Diary` moods and prose **never** leak back out.
  - **R-45 & R-46 (Deterministic + Gemini Day Coach & Patterns):** Deterministic daily capacity hours + server-side Gemini suggestions (`POST /api/v1/energy-cycle/day-plan`) and 14–60 day non-medical correlations (`POST /api/v1/energy-cycle/patterns`). Always user-confirmed.

### Module 5 — Finances (`Budget` · `Savings` · `Debt & Wallet` — `R-1`–`R-22`, `R-35`–`R-37`)
All existing v3 Finance features preserved cleanly across 3 sub-tabs:
- **`Budget`:** Weekly Monday–Sunday budget (`Asia/Manila`), Record Expense with learned-rule / Gemini categorization, 13 customizable categories + 60+ subcategories, unified `80%` / `100%` alerts (`ADR-003`), Donut & 7-day charts, Past Weeks recaps, and OTP-stripping SMS/CSV import.
- **`Savings`:** Alkansya jars with mandatory backing account (`R-14`) & future deadline (`R-16`), 4 container skins, dynamic `required_per_day` / `required_per_week` (`R-12`), coin-drop deposit, Goal Reached celebration (`R-15`).
- **`Debt & Wallet`:** Combined manual accounts (`bank`, `ewallet`, `digital_bank`, `cash_stash`; `last4` max, auditable adjustments `R-2`, 7-day staleness prompt `R-37`) alongside Obligations/Debts (overpayment prevention `R-17`, partial/full payments, 3-day reminders `R-19`, quiet sync to `Planner → Calendar`).

### Module 6 — Keepsakes: Private Diary 🔒 & Unlocked Bookshelf (`R-23`–`R-26`, `R-47`, `R-48`)
Unified under **Keepsakes** with two clearly separated sub-tabs:
- **`Diary 🔒` (Server PIN-Locked, Separate from Checklist):** Server-verified 4-digit PIN (scrypt, 5-attempt escalating lockout, 10m inactivity auto-lock), AES-256-GCM encrypted entries, draggable stickers, 10 moods (strictly one-way private `R-50`), Weekly Emotional Weather, and 6 verified song suggestions (Gemini → Deezer → Spotify Search) with visual spinning vinyl & 30s preview (zero background audio `C6`).
- **`Bookshelf` (Phase E — Unlocked):** Unlocked monthly calendar where tapping any day saves up to **5 client-compressed WebP photos** (`<= 500 KB`, EXIF GPS stripped, private Storage signed URLs) with selectable frame style (`Instant Print`, `Postage Stamp`, `Clean Minimal`), accent color, sticker, and caption — compiling automatically into customizable **Monthly Book Spines** on the visual **Shelf of Years**, plus Favorites & Quotes.

### Module 7 — Calm Reset, Data Ownership & Companion (`R-29`–`R-34`)
Calm Reset with server snapshot (`R-29`), re-auth gated JSON & ledger CSV exports via 15-min signed URLs (`R-30`), 30-day account deletion purge (`R-31`), and Phase F Chesty Companion/Stars (`R-32`–`R-34`).

---

## 7. Non-Goals (Explicitly Out of Scope)

Live bank syncing / Open Finance / bank credentials / OTP storage; on-device SMS reading; wallet passes; storing receipt photos or receipt scanning outside the grocery list (the grocery receipt scan is allowed, `ADR-063`); background audio/radio; writing to her Spotify library; Global Quick Capture (`Cmd+K`); separate Vision Board tab; Overview Focus Timer; medical diagnosis or contraception claims; verbatim copying of third-party layouts; fake social proof. **Deferred (`ADR-019`):** Detailed Workout sets/reps & Meal calorie logs.

---

## 8. Phased Scope Summary (See [`ROADMAP.md`](ROADMAP.md))

> History: phases A–F are complete. The descriptions below record the plan at the time; themes, fonts and the number of spaces changed later (`ADR-049`, `ADR-063`, `ADR-064`).

- **Phase A (NOW):** P0 Security, Schema Drift (including `profiles.theme` migration to 5 Stitch slugs), Testing Foundation, Modularization (`src/api.ts`), Separate Checklist from Diary, and installing the approved Stitch Design System foundation (`@fontsource/poppins`, `shadcn/ui`, `Animate UI`, 5 Stitch Light themes defaulting to **Sand & Terracotta**). *(Visual Approval Gate PASSED per `ADR-025`.)*
- **Phase B:** Life Core — **5-UI App Shell** (`Overview`, `Planner`, `Energy & Cycle`, `Finances`, `Keepsakes` + Stitch Mobile Floating 5-Icon Capsule Dock + **Discrete Mode**), Unified `Overview`, `Energy & Cycle` (`Dashboard` + `Mood & Patterns` + Tier 1 Huawei Screenshot Vision + Gemini Day Coach), `Planner` (`Today` + `Calendar` with quiet Finance deadline markers), and **Sunday Reset + Unaccomplished History**.
- **Phase C:** `Planner → Habits` (Growing Habit Tree + Daily Forest + Yearly Overview), `Planner → Goals` (6-Area Life Compass + Goals + Word of the Year), and Finance Backend Parity (rollover, atomic ledger, live music adapter, notifications, signed exports).
- **Phase D:** **Compact Optional Focus Timer** inside `Planner → Today` + calm Planned-vs-Actual reflection, **Warm Dark Mode** across all 5 Stitch themes, swappable icon packs, **lightweight `.ics` calendar import**, and Infinix MacroDroid/Tasker health webhook.
- **Phase E:** `Keepsakes → Bookshelf` (Unlocked 3D Monthly Photo Bookshelf & Calendar — 5 EXIF-stripped WebP photos/day).
- **Phase F:** Direct **Huawei Health Kit Cloud REST API** OAuth (Developer Sandbox first) + Chesty Companion/Stars.

---

## 9. Success Metrics & Constraints

- **Financial Integrity:** `0` floating-point drift; `0` cross-user RLS leaks; `100%` ledger agreement (`R-36`).
- **Rollout Scale (`ADR-024`):** Optimized first for personal + close-friends use (`1–20` users, `$0–$5/month` infra), while retaining production-grade multi-tenant RLS and RA 10173 SPI protections.
- **Performance SLOs:** Reads p95 `< 500ms`; mutations `< 300ms`; AI categorize/day-plan `< 2.5s`; Huawei screenshot Vision `< 5s`; song curation & pattern report `< 12s`.

---

## 10. Pre-Implementation Gates

- [x] **Visual Approval Gate (`ADR-016`, `ADR-025`):** Approved 5-UI Stitch UI Kit prototype (`Sand & Terracotta` default, all 5 Light themes, Bold/ExtraBold Poppins, `shadcn/ui` + `Animate UI`, zero Quick Capture, compact Focus Timer in `Planner → Today`, Dark Mode deferred to Phase D).
- [ ] Approve **Phase A Implementation Plan** before editing application source code.
- [ ] Confirm external developer settings when reaching those phases (Deezer/Spotify keys in Phase C, Huawei AppGallery Connect personal sandbox project in Phase F).

---

## 11. Definition of Done

- [ ] Requirements and business rules (`R-1`–`R-50`) implemented with zero `/docs` contradictions.
- [ ] Verified across Desktop (`1440px`), Tablet (`834px`), and Mobile (`390px`) across all **4 themes** in light and Warm Dark, and Discrete Mode.
- [ ] Unit, integration, RLS isolation, and E2E tests pass; typecheck, lint, and build succeed.
- [ ] Security & RA 10173 SPI checklist passes; affected `/docs/*.md` and [`CHANGELOG.md`](CHANGELOG.md) updated.
