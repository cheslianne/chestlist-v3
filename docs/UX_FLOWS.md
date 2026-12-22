# UX Flows

**Product:** Chestlist (`chestlist-v3` — Life & Finance OS)
**Last Updated:** 2026-12-22

This document maps every end-to-end user journey across the **8 Chestlist spaces** (`ADR-025`, `ADR-064`) and their horizontal sub-tabs, specifying **Success**, **Failure**, **Loading**, and **Empty** states.

---

## Application Navigation Map (`ADR-025`, Supersedes `ADR-013`)

```text
Public Landing (4 Light Themes) ────────┬─► 3-Step Sign Up & Onboarding ──┐
                                        └─► Sign In / OAuth / Reset ──────┴─► App Shell (8-space Sidebar / 5-icon Mobile Dock + Discrete Eye)
                                                                                 ├── Overview       (Unified Home + Week Strip + Sunday Reset)
                                                                                 ├── Planner        [Today | Calendar | Habits | Goals | Meals]
                                                                                 ├── Energy & Cycle [Dashboard | Mood & Patterns | Trackers]
                                                                                 ├── Finances       [Budget | Savings | Debt & Wallet | Cravings]
                                                                                 ├── Keepsakes      [Diary 🔒 (PIN Gate) | Bookshelf | Achievements]
                                                                                 ├── Library        (Reading now + Add a book + Quotes)
                                                                                 ├── Learning       (Courses: cards or table)
                                                                                 └── Bucket list    (Still to do + Done polaroids)
```

> **Mobile Navigation:** The first five spaces (`DOCK_SPACES`) sit directly inside the **Stitch Floating 5-Icon Capsule Dock** — zero "More" overflow drawer. Global Quick Capture (`Cmd+K`) is intentionally removed (`ADR-025`). Dock and sidebar use the same names (`Overview`, `Planner`, `Energy`, `Finances`, `Keepsakes`; the dock shortens only `Energy & Cycle`). Library, Learning and Bucket list are in the sidebar only; how phones reach them is part of the phone pass (`ADR-064`).
>
> **URLs (`ADR-044`):** every space and sub-tab has a path (`/`, `/planner/today`, `/finances/debt-wallet`, …). Refresh keeps your place, pages can be bookmarked, and Back/Forward move between spaces.

---

## Part A — Core Identity, Global Controls & Unified Home

### Flow 1 — Public Landing, Sign-Up Onboarding & Sign-In
1. Visitor previews the **4 light themes** (`Blush & Espresso` default, `Pistachio Cream`, `Honeybee Amber`, `Sakura Blossom`) on Landing (truthful copy only — zero fake testimonials/ratings).
2. **Sign-Up (3 Steps, hidden while new accounts are closed, `ADR-067`):**
   - Step 1: Name, Email, Password (or Google/Apple OAuth).
   - Step 2: Spending style, starter Alkansya (`cash_stash`) name, optional starter bank/e-wallet, optional **Menstrual Cycle Tracking opt-in** (with cycle length default `28` days).
   - Step 3: Pick a theme (`Blush & Espresso` default) + optional 4-digit Diary PIN.
3. **Sign-In:** Generic breach-safe errors (`"Email or password is incorrect. Try again."`), `300ms` shake, 5-attempt lockout.
- **Loading / Failure:** Disabled CTA spinner; clear inline validation; email-confirmation holding screen when enabled.

### Flow 2 — Unified Overview Dashboard & Discrete Mode
1. Authenticated user lands on **Overview** (or the space in the address, `ADR-044`).
2. Top greeting shows `Asia/Manila` date and the interactive **7-day Week Strip**. The **Sunday Reset** button sits in the header Fri–Sun only; Mon–Thu it is a small "Weekly reset" link under the week strip (`R-38`).
3. **Daily check-in** is collapsed to one line ("Not started yet", "Morning ✓ · Night not done yet", or "All done") with one button for the next part. It opens on that button, on the "+" Daily check-in shortcut, or on Chesty's evening Say Hi. Its night review keeps "Priorities done" and habit ticks, because they feed the trackers and Wrapped.
4. Layout: left column Today's Priorities, Time Blocks, Habit Tree; right column **Money Pulse first**, then Energy & Cycle (with the walking-streak chip), the daily affirmation, and Chesty. Priority badges ("Top 3", priority level) show only when they differ between the listed tasks. The task line reads "Today's tasks · 2 of 6 done" (the day's tasks only, ADR-046) and opens Planner › Today. The priorities list shows the day's open tasks, starred first, then overdue ones.
5. **Energy & Cycle Card:** Displays last night's sleep (or `"Import Huawei Screenshot"`), interactive **Energy Arc Scrubber** (`Rest / 30% / 50% / 100%`), current Cycle phase badge (or calm `"Rest day · Gentle pace"` when **Discrete Mode** is active), and 1-tap `"Apply to today"` AI Day Coach recommendation.
6. **Top Priorities & Habit Tree:** Inline quick-add task input, Top Priorities checklist with live companion progress, and **Today's Habit Tree** 1-tap bloom toggles.
7. **Money Pulse Tile:** Computed weekly budget left (`R-36`, masked as `₱••••` when **Discrete Mode** is toggled), interactive 7-day hover spend chart, 3-track Stitch progress pulse, Alkansya quick deposit, and conditional 3-day debt reminder banner.
- **Loading / Error:** A skeleton of the Overview layout shows while data loads (also before sign-in finishes); after 4 s it adds "Still loading. After a quiet spell the server can take up to a minute to wake up." The page appears once money data is in; Today's Priorities, Time Blocks and the Habit Tree show "Loading…" until their data arrives. Non-destructive retry banner on failure.

### Flow 3 — Sunday Reset Ritual & Unaccomplished History (`R-38`, `R-39`)
1. Anytime on **Sunday** (or clicking `"Sunday Reset"` in Overview/Planner), the **Sunday Reset** modal opens without prematurely locking out Sunday evening expenses (Finance cutoff occurs strictly at Sunday `23:59:59 Asia/Manila`):
   - **Step 1 — Unaccomplished Review:** Lists every task/priority from Mon–Sun not marked `Done`. User picks per item (or bulk): `Carry to next week`, `Move to Inbox`, or `Archive` (calm, zero-guilt copy).
   - **Step 2 — Habits & Energy Recap:** Shows weekly habit completion %, best habit, average sleep hours, energy curve, and top mood.
   - **Step 3 — Finance Weekly Recap (`R-9`):** Shows `"Total spent: ₱X"`, `"Total money now: ₱Y"`, category donut, and confirms next week's budget (no carryover `R-8`).
   - **Step 4 — Set Next Week's Focus:** User sets Top Focus + optional key commitments and taps `"Done / Complete Sunday Reset"`.
2. System saves an immutable `weekly_reviews` snapshot (preserving both accomplished and unaccomplished history) and refreshes Monday's slate cleanly.
- **Empty State:** If all tasks were completed, Step 1 displays a calm celebratory check: `"You finished everything this week!"`.

---

## Part B — Life Operating System Flows

### Flow 4 — Planner (`Today` | `Calendar` | `Habits` | `Goals`)
1. User clicks **Planner** in the vertical sidebar (or floating capsule dock) → opens **`Today`** by default with horizontal tabs above (`Today`, `Calendar`, `Habits`, `Goals`).
2. **`Today` Tab (Unlocked Checklist + Companion + Hydration + Optional Focus Timer):**
   - Pick any date; **one task list** (ADR-046): add tasks with priority, category (`General` / `School Activity`), minutes and project; star up to 3 per day as Top 3 (a 4th is blocked: "You already have 3 in your Top 3. Unstar one first."); filter by category. Below it, **Overdue** lists unfinished tasks from earlier days, newest first, with "Dec 15 · 1 day ago" and a Move to today button. The **5-state Daily Companion** (Chesty) counts the chosen day's tasks only (`R-27`, `R-28`).
   - Manage custom color-coded **Time Blocks**, set **Daily Affirmation**, tap **Hydration** cups to fill water intake, and log **End-of-Day** notes (Win, Gratitude, Tomorrow's Plan).
   - *(Phase D)* Use the **compact optional Focus Timer** (`Start / Pause / Reset`) tucked below Hydration + review **Planned vs. Actual** calmly.
3. **`Calendar` Tab:**
   - Switch between 7-day Weekly time-blocked grid (Sunday marked Reset Day) and Monthly Calendar populated with dated tasks, **4 Priority Buckets**, **Smart Queues & Projects** (`Today`, `Yesterday`, `Overdue`, `Inbox`, Project Manager), and optional toggleable soft markers for **Finances Debt due dates & Savings goal deadlines** (`ADR-022`).
   - *(Phase D)* Upload a lightweight **`.ics` timetable file** (`<= 1 MB`) to populate recurring school/work blocks.
4. **`Habits` Tab (Phase C — Monthly Grid, Growing Habit Tree & Yearly Overview):**
   - Pick any month (`Jan`–`Dec`); up to 15 daily habits in a visual grid. Ticking any cell **instantly** recalculates goal/done/%/streak, **Today's Bloom** 5-stage tree (`Seed → Sprout → Sapling → Budding → Full Bloom`), daily progress chart with mini trees (**Daily Forest**), and weekly bars highlighting Best Week.
   - Switch sub-views for Weekly (Weeks 1–5 + ring), Monthly (up to 16 + Monthly Learning & Reflection), Yearly habits (up to 15), and **Yearly Overview** (12 monthly trees, Year in Numbers, monthly breakdown rings).
5. **`Goals` Tab (Phase C — 6 Areas of Life Compass & Goals):**
   - Manage **6 Areas of Life** (`Finances`, `Career / School`, `Personal Growth`, `Health & Wellness`, `Relationships`, `Home`) in Board/Table Life Compass views (`Current Reality`, `Ideal Vision`, `Non-Negotiables`, `Challenges`, `Opportunities`).
   - Create monthly/yearly **Goals & Sub-Goals** with 6-area progress bars, status donut, **Word of the Year**, and **Yearly Focus**.
- **Empty States:** Calm editorial prompts (`"No tasks yet. What's your Top 3?"`, `"Plant your first habit"`).

### Flow 5 — Energy & Cycle (`Dashboard` | `Mood & Patterns`)
1. User clicks **Energy & Cycle** → opens the unified **`Dashboard`** displaying Sleep + Energy Arc Scrubber + Opt-In Cycle Phases + Huawei Import in one view, with **`Mood & Patterns`** beside it.
2. **`Dashboard` Tab:**
   - Log bedtime, wake-up time, and sleep hours (color-coded sleep guide updates live), OR tap **"Import Huawei Health Screenshot"** (from Huawei Health on Infinix Android) → upload screenshot → Gemini Vision extracts sleep hours, stages, and sleep score → confirm with one tap.
   - Slide Energy selector (`Rest`, `30%`, `50%`, `100%`) → updates recommended daily focus hours immediately.
   - Manage opt-in **Menstrual Cycle Phases** (`Menstrual`, `Follicular`, `Ovulatory`, `Luteal`), predicted next period, `"My period started today"` / `"Started on another day"`, monthly cycle/capacity calendar, and prominent non-medical disclaimer.
   - *(Phase D)* Optional MacroDroid/Tasker webhook sync; *(Phase F)* Connect Huawei ID via OAuth (Developer Sandbox/Personal Mode) for automatic morning sync.
3. **`Mood & Patterns` Tab (`R-45`, `R-46`, `R-50`):**
   - Pick daily mood (10 canonical moods) and weather; view monthly Mood & Weather donut charts + reflection notes. Daily mood here may pre-fill a suggestion in `Keepsakes → Diary 🔒`, while `Diary` moods never leak back out.
   - Tap `"Plan my day based on my energy"` → deterministic capacity + Gemini proposes Top 3 Priorities, realistic time blocks, and tasks to slide to higher-energy days (user confirms before applying).
   - Tap `"Analyze my patterns"` (14–60 day window) → Gemini summarizes calm non-medical sleep/cycle/energy/habit correlations.
- **Failure / Loading:** Unreadable Huawei screenshot falls back cleanly to manual sleep inputs without losing form state; AI timeout never blocks manual planning.

---

## Part C — Money & Keepsakes Flows

### Flow 6 — Finances (`Budget` | `Savings` | `Debt & Wallet`)
All existing Chestlist Finance flows live cleanly inside **Finances**:
- **`Budget`:** Weekly Monday–Sunday budget (`Asia/Manila`, paired with Sunday Reset), Record Expense modal with instant learned-rule / Gemini categorization, 13 customizable categories + 60+ subcategories (`ManageCategoriesModal`, `CategoryDeleteModal`), unified `80%` (`"Getting tight"`) / `100%` (`"Over budget"`) limit cards, Donut & 7-day charts, Past Weeks recaps, and OTP-stripping SMS/email paste & CSV import (`C11`).
- **`Savings`:** Alkansya jars grid with mandatory backing account (`R-14`) & future deadline (`R-16`), 4 skins, dynamic `required_per_day` / `required_per_week` (`R-12`), coin-drop deposit animation, Goal Reached celebration (`R-15`). **Withdraw** (goal page, ADR-062): amount + "Send it to" account → one confirm ("Take ₱X out of {goal} and send it to {account}?" with "Yes, take it out" / "Keep it saved"); never more than the goal has saved; a completed goal reopens if it drops below target.
- **`Debt & Wallet`:** Side-by-side manual account stack (`Bank`, `E-wallet`, `Digital bank`, `Cash stash`; `last4` max, auditable adjustments `R-2`, 7-day staleness prompt `R-37`) and Obligations list (overpayment prevention `R-17`, partial/full payments, 3-day reminders `R-19`, `"All paid!"` celebration `R-20`, synced read-only to `Planner → Calendar`).

### Flow 7 — Keepsakes (`Diary 🔒` | `Bookshelf`)
1. **`Diary 🔒` Tab (Server PIN-Locked, Separate from Checklist):**
   - Selecting `Diary 🔒` while locked renders `NotesPinGate` (4-digit PIN verified server-side, 5-attempt escalating lockout `60s/300s/900s`, Forgot PIN password re-auth preserving encrypted entries, 10-minute inactivity auto-lock + `"Lock Diary"`).
   - Unlocked view offers chronological journal entries, subtle paper composer (`"What happened today?"`), draggable stickers, 10-mood AI/manual tag pill (optionally pre-filled from `Energy & Cycle` without ever leaking back out `R-50`), Weekly Emotional Weather chart (`R-26`), and 6 verified song suggestions (Gemini → Deezer → Spotify Search) with visual spinning vinyl & 30s preview / optional Spotify embed (zero background audio `C6`).
2. **`Bookshelf` Tab (Phase E — Unlocked Archive):**
   - Switching to `Bookshelf` inside `Keepsakes` requires **no Diary PIN**.
   - **Shelf of Years:** Horizontal shelves by year (`2026`, `2027`...) lined with tactile vertical **Monthly Book Spines** (`Jan`–`Dec`). Tapping a spine opens that month's folio scrapbook + Favorites & Quotes.
   - **Monthly Calendar & Photo Framing:** Tapping any date opens `"Save Today's Moment"`: choose frame style (`Instant Print`, `Postage Stamp`, `Clean Minimal`), accent color, sticker, 1-line caption, and up to **5 photos** (client-compressed to WebP `<= 500 KB` with EXIF GPS stripped).
- **Loading / Failure:** Upload progress bar per photo; clear inline message if >5 photos selected for a day or upload fails (with per-photo Retry).

### Flow 8 — Library, Learning & Bucket list (`ADR-064`)
1. **Library:** type a title to search Open Library and pick a match, or fill in the details by hand (author, pages, genres, shelf; `ADR-065`) → it shows under Reading now → move the bookmark with − / + or type the page. The pages gained are logged to that day; the last page finishes the book and asks for a rating and one sentence. Shelves can be filtered by genre. Pressing a cover opens a larger preview with what the book is about, its details, saved quotes, the page counter and the shelf menu. Switch between List and Bookshelf at the top. Save quotes and set a yearly goal.
2. **Learning:** add a course (link must be `https://`) → tick modules → log study time (+15m / +30m / +1h). Switch between cards and a sortable table.
3. **Bucket list:** add an item (category, year, optional cost and savings jar) → tick it off → add a photo; done items show as polaroids.
- **Empty States:** one short line and the add form or button.

### Flow 9 — Export, Calm Reset & Account Deletion
- Opened from Profile/Settings in the sidebar footer (or mobile header):
  - **Export:** JSON (full dataset; re-auth required before including Diary or Cycle SPI) and CSV (ledger/tasks/habits; excludes Diary/Cycle) delivered via 15-minute signed URLs (`R-30`).
  - **Calm Reset (`R-29`):** Creates downloadable snapshot first, archives active finance trackers while keeping Diary, Weekly History, Habits, Energy & Cycle, Bookshelf, and Settings.
  - **Delete Account (`R-31`):** Offers export first, requires password re-auth, triggers 30-day grace purge across Postgres and Supabase Storage.

**Phone layout (ADR-061, Dec 19):** the quick-add + sits in the bottom bar on phones; the top and bottom bars hide while scrolling down; the locked Diary shows only the PIN keypad on phones.
