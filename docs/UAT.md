# Chestlist v4.0 — Complete User Acceptance Testing (UAT) Document

**Version:** `v4.0` (`chestlist-v3` on `main`)  
**Scope:** End-to-end User Acceptance Testing across all **5 Spaces**, sub-tabs, modals, AI features, security guards, Light & Warm Dark Mode, and Desktop + Mobile viewports.  
**Total Coverage:** **10 Batches · 82 Test Cases** (~5–10 minutes per batch)

---

## 1. Pre-Flight Setup & Test Matrix

Before beginning UAT on your laptop, pull the latest code and start the app:

```powershell
git pull origin main
npm install
npm run dev
```

### Environments & Viewports to Cover
| Dimension | Target |
| :--- | :--- |
| **Desktop** | Chrome / Edge (`1280×800` or wider) |
| **Mobile** | Chrome DevTools Device Mode (`390×844`) or phone browser |
| **Color Modes** | Warm Light Mode (default) + Warm Dark Mode |
| **Themes** | `Sand & Terracotta` (default), `Blush & Espresso`, `Pistachio & Cream`, `Honeybee Amber`, `Sakura Blossom` |
| **Account State** | Signed-in Supabase account (or Dev Demo Mode for quick UI checks) |

### Status Legend
- `[ ]` Pending
- `[✓]` Pass
- `[✗]` Fail (log ID + screenshot in Section 3)
- `[–]` Deferred / Optional

---

## 2. Batch Sign-Off Summary

| Batch | Module / Space Covered | Cases | Status | Tester Notes |
| :---: | :--- | :---: | :---: | :--- |
| **Batch 1** | Launch, Auth, 5-Space Shell, Themes & Privacy | 9 | `[ ]` | |
| **Batch 2** | Space 1 — Overview, Sticky Note, Chesty & Sunday Reset | 9 | `[ ]` | |
| **Batch 3** | Space 2A — Planner (`Today` & `Calendar`) | 10 | `[ ]` | |
| **Batch 4** | Space 2B — Planner (`Habits` & `Goals`) | 9 | `[ ]` | |
| **Batch 5** | Space 3 — Energy & Cycle (`Dashboard` & `Mood & Patterns`) | 7 | `[ ]` | |
| **Batch 6** | Space 4A — Finances (`Budget` & `Categories`) | 8 | `[ ]` | |
| **Batch 7** | Space 4B — Finances (`Savings`, `Debt` & `Wallet`) | 8 | `[ ]` | |
| **Batch 8** | Space 5A — Keepsakes (`Private Diary 🔒` & Music Clip Scrubber) | 10 | `[ ]` | |
| **Batch 9** | Space 5B — Keepsakes (`Unlocked Photo Bookshelf`) | 6 | `[ ]` | |
| **Batch 10** | Mobile, Dark Mode Sweep, Accessibility & Security Smoke | 7 | `[ ]` | |

---

## Batch 1 — Launch, Auth, 5-Space Shell, Themes & Privacy
*Goal: Confirm sign-in, navigation ergonomics, all 5 Stitch themes, Warm Dark Mode, Discrete Mode, and global settings work smoothly.*

| ID | Feature / Area | Steps to Execute | Expected Result | Status |
| :--- | :--- | :--- | :--- | :---: |
| **UAT-1.1** | **Landing, Sign Up & Login** | Open the app. Verify Landing page copy & buttons. Sign in with your account (or create a test account / enter Demo Mode). | Loads cleanly into **Overview** with Bold Poppins typography and zero console/white-screen errors. | `[ ]` |
| **UAT-1.2** | **5-Space Vertical Sidebar & Scroll Reset** | Scroll partway down a page, then click each of the 5 vertical spaces: `Overview`, `Planner`, `Energy & Cycle`, `Finances`, `Keepsakes`. | Each space loads cleanly, active pill highlights clearly, and the viewport automatically scrolls back to the top. | `[ ]` |
| **UAT-1.3** | **Sidebar Collapse & Expand** | Click the sidebar collapse button next to the Chestlist logo, interact with icon tooltips, then expand again. | Sidebar shrinks/expands smoothly without clipping icons or shifting main content off-screen. | `[ ]` |
| **UAT-1.4** | **5 Color Themes Switcher** | Click the palette icon in the sidebar footer and cycle through all 5 themes (`Sand & Terracotta`, `Blush & Espresso`, `Pistachio & Cream`, `Honeybee Amber`, `Sakura Blossom`). | Theme popover renders inside the viewport (never cut off at bottom-left); all cards, badges, and buttons re-skin harmoniously. | `[ ]` |
| **UAT-1.5** | **Warm Dark Mode Toggle** | Click the moon/sun toggle in the sidebar footer, visit 2–3 spaces, then refresh the browser. | Warm matte dark palette applies smoothly (zero harsh `#000` black); text, icons, and badges stay readable; mode persists across reload. | `[ ]` |
| **UAT-1.6** | **Discrete Mode (Public Screen)** | Switch **Discrete Mode** `ON` in the sidebar footer, then visit **Overview**, **Finances**, and **Energy & Cycle**. Turn it `OFF` again. | Peso balances, sensitive cycle phase/notes, and private previews mask/blur cleanly while ON and restore cleanly when OFF. | `[ ]` |
| **UAT-1.7** | **Settings & Data Modal** | Click your profile card (`Settings & data`) at the bottom-left. Open **Teach Chestlist AI**, save a preference, and click **Export JSON**. | Modal opens cleanly, AI preferences save without error, and a valid JSON backup downloads to your device. | `[ ]` |
| **UAT-1.8** | **Notifications Bell (80% Budget Alert)** | Trigger a category spending limit ≥ 80% (see Batch 6), then click the bell icon in the sidebar footer. | Notification badge count reflects active warnings and popover lists the matching categories cleanly. | `[ ]` |
| **UAT-1.9** | **Sign Out Flow** | Open Sign Out from the profile/settings controls, cancel once, then confirm sign out. | Confirmation modal behaves cleanly; signing out clears active session and returns to Landing/Login. | `[ ]` |

---

## Batch 2 — Space 1: Overview, Sticky-Note Affirmation, Chesty & Sunday Reset
*Goal: Verify the home dashboard, pinned affirmation sticky note, Chesty buddy & closet, and weekly Sunday Reset ritual.*

| ID | Feature / Area | Steps to Execute | Expected Result | Status |
| :--- | :--- | :--- | :--- | :---: |
| **UAT-2.1** | **Overview Hero & Today's Date** | Open **Overview** and check greeting, date badge, and top-level layout alignment. | Header and 2-column grid balance neatly with zero overlapping cards or cut-off labels. | `[ ]` |
| **UAT-2.2** | **Pinned Daily Affirmation Sticky Note** | Locate the yellow pinned **Daily Affirmation** sticky note at the top of the right column. Click **Write / Edit**, enter a quote, press **Pin note** (also test `Ctrl+Enter` and `Escape`), and refresh. | Looks like a real pinned sticky note (top washi tape + folded bottom-right corner); saved quote stays prominently displayed on the note after reload and syncs to `Planner → Today`. | `[ ]` |
| **UAT-2.3** | **Today's Priorities & Checklist Progress** | Add 1–3 priorities in **Today's Priorities**, tick them done, and check the checklist progress bar. | Tasks save cleanly, `+ Add` fits on mobile without overflow, and ticking all daily checklist items triggers the celebration smoothly. | `[ ]` |
| **UAT-2.4** | **Today's Time Blocks Preview** | Review **Today's Time Blocks** on Overview and click **Edit schedule**. | Displays today's blocks with color indicators and jumps straight to `Planner → Today`. | `[ ]` |
| **UAT-2.5** | **Today's Growing Habit Tree** | Tap 1-click daily habit pills inside the **Habit Tree** card on Overview. | Tree progresses smoothly across 5 growth stages (`Seed` → `Sprout` → `Sapling` → `Budding` → `Full Bloom`), and hitting 100% awards Chesty Stars (`+10 ★`). | `[ ]` |
| **UAT-2.6** | **Energy & Cycle Quick Pulse** | Tap an energy level directly on the Overview **Energy & Cycle** card, then click **Open**. | Logs today's energy level immediately, updates the status text, and navigates to `Energy & Cycle → Dashboard`. | `[ ]` |
| **UAT-2.7** | **Money Pulse & Quick Jumps** | Verify the displayed weekly allowance matches your configured budget (e.g., `₱1,500`), then click **Deposit to Alkansya** and **Wallet**. | Amounts match Finances accurately; button icons stay clearly visible in Light & Dark Mode; links open the exact target tab. | `[ ]` |
| **UAT-2.8** | **Chesty Companion & Closet** | Claim daily check-in (`+5 ★`), rename Chesty inline, open **Closet**, unlock an item, and equip/unequip a Hat, Accessory, or Aura. | Star balance updates accurately, Chesty wears equipped items immediately, and evolution stage never downgrades. | `[ ]` |
| **UAT-2.9** | **Sunday Reset & Past Resets History** | Click **Sunday Reset**. Review completed vs. unfinished tasks, pick actions (`Carry next week`, `Move to Inbox`, `Archive`), write next week's focus & reflection, click **Save Sunday Reset**, then open **Past Resets**. | Long task titles wrap cleanly; modal body scrolls independently while the bottom action bar stays pinned opaque; saving awards `+15 ★` and logs an immutable weekly snapshot in **Past Resets**. | `[ ]` |

---

## Batch 3 — Space 2 (Part A): Planner → `Today` & `Calendar`
*Goal: Verify daily planning, Bible Verse of the Day, hydration, tasks, time blocks, focus timer, projects, unlocked checklist, and calendar import.*

| ID | Feature / Area | Steps to Execute | Expected Result | Status |
| :--- | :--- | :--- | :--- | :---: |
| **UAT-3.1** | **Planning Date Switch & Synced Sticky Note** | On `Planner → Today`, verify the yellow **Daily Affirmation** sticky note sits at the top of the left column with the quote pinned in Batch 2. Switch the date picker to yesterday, pin a different note, then switch back to today. | Each date maintains its own sticky note cleanly without stale editor state leaking across dates. | `[ ]` |
| **UAT-3.2** | **Bible Verse of the Day** | Inspect the upper-right card directly above **Hydration Tracker**. Click the **Shuffle (Refresh)** icon twice, click **Copy**, then switch planning date. | Shows today's verse, theme pill, and reference; shuffle rotates smoothly to new verses; Copy copies quote + reference with toast; switching date loads that day's verse. | `[ ]` |
| **UAT-3.3** | **Hydration Tracker Independence** | Tap water glasses up and down (e.g., `5 / 8 cups`) and refresh the page. | Cups fill interactively, persist after reload, and **never** wipe or alter your saved Daily Affirmation or Daily Notes. | `[ ]` |
| **UAT-3.4** | **Scheduled Tasks (Add, Priority, Top 3, Inline Edit, Delete)** | Add tasks across all 4 priorities (`Very High`, `High`, `Medium`, `Low`), star up to 3 as **Top 3**, click **Edit (Pencil)** to rename/re-prioritize, toggle done, and delete one. | All edits persist cleanly, priority color badges match, and task counter updates immediately. | `[ ]` |
| **UAT-3.5** | **Smart Task Queues** | Click each pill in the 2×2 Smart Queue grid (`Today`, `Yesterday`, `Overdue`, `Inbox`). | All 4 pills have uniform height/alignment and accurately filter tasks for each queue. | `[ ]` |
| **UAT-3.6** | **Custom Time Blocks (Add & Inline Edit)** | Add a time block (e.g., `09:00 AM` – `10:30 AM`) and verify time picker digits aren't clipped. Click **Edit (Pencil)** to adjust time/title, toggle complete, and delete one. | Time inputs are roomy and legible; edited title, time range, and priority color save cleanly. | `[ ]` |
| **UAT-3.7** | **Compact Optional Focus Timer** | Choose `15m`, `25m`, or `45m`, link a task or time block, click **Start**, **Pause**, **Resume**, and finish/reset. | Counts down calmly with no jarring alarms or layout shift, and updates the **Planned vs. Actual** reflection. | `[ ]` |
| **UAT-3.8** | **End-of-Day Reflection Notes** | Fill **Daily Win**, **Gratitude**, and **Tomorrow's Plan**, save, and refresh the page. | All 3 reflection fields stay saved for the selected date. | `[ ]` |
| **UAT-3.9** | **Project Manager & Unlocked Checklist** | Create a **Project**, link a task to it, and check progress stats. Add & tick items in the **Checklist** section. | Project displays done/remaining counts accurately; **Checklist works with NO PIN** (completely separate from Private Diary). | `[ ]` |
| **UAT-3.10** | **Calendar View & `.ics` Import** | Switch to `Planner → Calendar`. Toggle **Week / Month**, check **Upcoming Events** & quiet Finance deadline markers, and import a `.ics` schedule file twice. | Scheduled tasks and Finance markers render cleanly; `.ics` import previews events before saving and skips duplicates cleanly on re-import. | `[ ]` |

---

## Batch 4 — Space 2 (Part B): Planner → `Habits` & `Goals`
*Goal: Verify all 4 habit cadences, Growing Habit Tree, Yearly Dashboard, 6 Areas of Life Goals, Vision Board, and Life Compass.*

| ID | Feature / Area | Steps to Execute | Expected Result | Status |
| :--- | :--- | :--- | :--- | :---: |
| **UAT-4.1** | **Daily Habit Grid, Streaks & Charts** | On `Planner → Habits → Monthly Grid`, verify active month pill scrolls into view. Add a **Daily** habit (optional minutes + weekly goal), tick multiple days across weeks. | Progress bar, %, streak (`🔥`), 4 Momentum Rings, Daily Progress Chart, mini Daily Forest trees, Weekly Progress Bars, and Top Habits ranking update instantaneously. | `[ ]` |
| **UAT-4.2** | **Weekly, Monthly & Yearly Habit Visibility** | Still on **Monthly Grid**, add 1 **Weekly**, 1 **Monthly**, and 1 **Yearly** habit. Tick `W1–W5`, the Monthly check, and `Q1–Q4`. Switch to another month and check Yearly ticks. | All 3 non-daily habits appear **immediately below the Daily Habit Grid** AND on the `Weekly · Monthly · Yearly` tab (with live count badge); Yearly `Q1–Q4` ticks stay visible in every month. | `[ ]` |
| **UAT-4.3** | **Edit Habit, Switch Cadence, Archive & Restore** | Click **Edit (Pencil)** on a habit to rename it and switch cadence (e.g., Daily ↔ Weekly). Archive a habit, open the **Archive** tab, test **Restore**, then archive again and **Delete** permanently. | Edit dialog saves cleanly; archived habits leave the active grid, restore intact, and delete permanently when confirmed. | `[ ]` |
| **UAT-4.4** | **Monthly Learnings, Mini Reminders & Reflection** | Add a **Monthly Learning**, add a **Mini Reminder**, write a **Habit Reflection**, click **Save Monthly Notes**, switch months and return. | All monthly notes stay saved and scoped to their specific month. | `[ ]` |
| **UAT-4.5** | **Yearly Overview & Tree Style Switch** | Open **Yearly Overview**. Review **Year in Numbers** & all 12 month cards in **Forest at a Glance**, switch tree pack (`Leafy` / `Sakura` / `Pine`), and click a month card. | Year totals, avg sleep, and top mood aggregate cleanly; tree illustrations update across Yearly & Overview; clicking a month opens that month's grid. | `[ ]` |
| **UAT-4.6** | **Word of the Year & Wrapping Guiding Focus** | Open `Planner → Goals`. Set **Word of the Year** and enter a 2–3 line **Guiding Yearly Focus**, save, and refresh. | Multi-line focus wraps cleanly inside its `<textarea>` with zero clipping and persists on reload. | `[ ]` |
| **UAT-4.7** | **6 Areas of Life Goals & Sub-Goals** | Add a Goal under one of the 6 Life Areas, add 2 Sub-Goals, tick the first (In Progress), then tick the second (Achieved). | Goal status auto-syncs (`Not Started` → `In Progress` → `Achieved`), Life Area bar fills, and **Year at a Glance** donut updates with balanced spacing. | `[ ]` |
| **UAT-4.8** | **Monthly Vision Board** | Add 1–2 vision images with captions for the active month, reload, and remove/replace one. | Images display cleanly without distortion and persist across reloads. | `[ ]` |
| **UAT-4.9** | **Life Compass (Board & Table Views)** | Add Life Compass items, edit priority/status, delete one, and toggle between **Board** and **Table** view. | Both views stay synchronized and readable at desktop and mobile widths. | `[ ]` |

---

## Batch 5 — Space 3: Energy & Cycle (`Dashboard` & `Mood & Patterns`)
*Goal: Verify sleep, energy, opt-in menstrual cycle phases, AI Day Coach, and mood/weather analytics.*

| ID | Feature / Area | Steps to Execute | Expected Result | Status |
| :--- | :--- | :--- | :--- | :---: |
| **UAT-5.1** | **Sleep Log & Time Pickers** | On `Energy & Cycle → Dashboard`, enter Bedtime and Wake-up time (check for zero digit clipping) and save Sleep. | Calculates sleep duration accurately and shows the color-coded sleep quality guide. | `[ ]` |
| **UAT-5.2** | **Energy Slider, Mood & Weather** | Adjust the **Energy** level, pick today's **Mood** and **Weather**, save, and verify updates on **Overview** and **Diary** draft banner. | Energy score updates smoothly, persists on reload, and syncs mood cleanly to Overview and one-way Diary draft pre-fill. | `[ ]` |
| **UAT-5.3** | **Opt-In Menstrual Cycle Tracking** | Toggle Cycle Tracking `ON`, set last period start & cycle length, log flow/symptoms + a private note, then toggle **Discrete Mode** `ON`. | Displays current cycle phase (`Menstrual` / `Follicular` / `Ovulatory` / `Luteal`) & upcoming estimate; Discrete Mode hides cycle details & private notes cleanly. | `[ ]` |
| **UAT-5.4** | **AI Day Recommendation** | Click **Generate / Refresh AI Day Recommendation** on the Dashboard. | Produces tailored pacing advice matched to your sleep, energy, and cycle phase (with reliable local fallback if AI key is offline). | `[ ]` |
| **UAT-5.5** | **Mood & Patterns Analytics** | Switch to `Energy & Cycle → Mood & Patterns`. Inspect Mood & Weather donut charts, save a Monthly Mood Reflection, and click **Analyze Patterns**. | Donut counts match logged days; reflection persists; Pattern Insights summarizes recent sleep/energy/mood trends cleanly. | `[ ]` |
| **UAT-5.6** | **Huawei Health Sync Cards *(Optional / Deferred)*** | Expand the collapsible Huawei import / sync sections (**Screenshot**, **Huawei JSON**, **Android Webhook**, **Cloud OAuth**). *(Full phone setup remains deferred.)* | Cards open/close cleanly, button icons have strong contrast in Light & Dark Mode, and generating/revoking a personal sync token works without error. | `[–]` |
| **UAT-5.7** | **Historical Date Navigation** | Switch the Energy & Cycle date picker to an earlier date, save a log, and switch back to today. | Past and present logs remain cleanly separated without overwriting each other. | `[ ]` |

---

## Batch 6 — Space 4 (Part A): Finances → `Budget` & `Categories`
*Goal: Verify customizable ₱1,500 weekly allowance, smart AI expense categorization, charts, category limits, and bulk tools.*

| ID | Feature / Area | Steps to Execute | Expected Result | Status |
| :--- | :--- | :--- | :--- | :---: |
| **UAT-6.1** | **Real Weekly Allowance (`₱1,500`)** | On `Finances → Budget`, click the allowance pill / **Edit allowance**, pick the `₱1,500` preset (and also test typing a custom amount), save, and refresh. | Weekly allowance updates to `₱1,500`, daily safe-spend pace recalculates immediately, and `₱1,500` stays persisted after reload (and on Overview Money Pulse). | `[ ]` |
| **UAT-6.2** | **Add Expense & AI Auto-Category** | Log 3 realistic PH student expenses (e.g., `"Angkas to campus"` `₱75`, `"Jollibee"` `₱120`, `"Photocopy handouts"` `₱40`). | Auto-categorizes quickly and accurately (even without Gemini key via smart local rules), updating remaining budget and charts immediately. | `[ ]` |
| **UAT-6.3** | **Edit & Delete Expense** | Click Edit on an expense, change amount/category/date/note and save; then delete a test expense. | Expense list, totals, Weekly Bar Chart, and Category Donut recalculate cleanly with zero stale numbers. | `[ ]` |
| **UAT-6.4** | **Weekly Bar Chart, Donut & Sunday Safety** | Add an expense dated on Sunday evening and review **Weekly Bar Chart** & **Category Donut**. | Sunday evening spending remains in the correct week (Monday `00:00` reset cutoff); charts render with balanced labels and zero overlap. | `[ ]` |
| **UAT-6.5** | **Category Limits & 80% Warning** | Set a weekly limit on a category (e.g., `Food` `₱200`), then log spending past 80% and past 100%. | Category card shows clear warning state at ≥ 80%, over-budget highlight at > 100%, and matches the sidebar notification bell. | `[ ]` |
| **UAT-6.6** | **Manage Categories & Safe Delete** | Open **Manage Categories**, create a custom category + subcategory, edit its color/label, then delete the test category. | Custom category appears in expense dropdowns; deleting prompts safely (`CategoryDeleteModal`) without losing expense history. | `[ ]` |
| **UAT-6.7** | **Paste Import & Weekly Recap Modal** | Test **Paste Import** with 2–3 pasted expense lines, and open **Weekly Recap**. | Paste import parses items cleanly before saving; Weekly Recap displays clear weekly summary metrics. | `[ ]` |
| **UAT-6.8** | **Search, Filter & Empty States** | Search expenses by keyword, filter by category, and test a search term with zero matches. | Filtering responds instantly and displays a clean empty state when nothing matches. | `[ ]` |

---

## Batch 7 — Space 4 (Part B): Finances → `Savings`, `Debt` & `Wallet`
*Goal: Verify Alkansya savings jars, debt tracking & archiving, wallet balances, and cross-space finance deadlines.*

| ID | Feature / Area | Steps to Execute | Expected Result | Status |
| :--- | :--- | :--- | :--- | :---: |
| **UAT-7.1** | **Create Savings Goal (Alkansya)** | On `Finances → Savings`, click **New Goal** (e.g., `Gadget fund`, target `₱5,000`, target date) and save. | Goal card displays full title cleanly (no premature `"Gadget fu..."` truncation) with progress bar & jar visual. | `[ ]` |
| **UAT-7.2** | **Deposit, Withdraw & Goal Detail** | Open a savings goal (`GoalDetailView`), log a deposit (e.g., `₱200`), then log a small withdrawal. Check Chesty Stars on Overview. | Jar fills smoothly, transaction history updates, and savings deposit awards Chesty `+5 ★`. | `[ ]` |
| **UAT-7.3** | **Goal Reached Celebration** | Deposit enough to reach 100% on a test goal. | `GoalReachedModal` appears cleanly and marks the goal achieved. | `[ ]` |
| **UAT-7.4** | **Add Debt & Partial Payment** | Switch to `Finances → Debt & Wallet`. Add a debt, inspect the **Progress Donut** header alignment, and log a partial payment. | Header never crowds the donut; remaining balance & progress ring recalculate accurately. | `[ ]` |
| **UAT-7.5** | **Debt Payoff & Inline Archive** | Pay off a test debt completely, then click the inline **Archive** button on a settled debt card. | Payoff triggers `DebtCompletionModal`; inline **Archive** cleanly moves the debt out of active cards. | `[ ]` |
| **UAT-7.6** | **Embedded Wallet Layout** | Inspect the **Wallets / Accounts** section inside `Finances → Debt & Wallet`. | No redundant back arrow at the top and no duplicate account-type label beneath wallet names. | `[ ]` |
| **UAT-7.7** | **Add Account, Update Balance & Transactions** | Create a wallet (`Bank` / `E-wallet` / `Digital bank` / `Cash stash`), update its balance, and record an income/transfer transaction. | Balances recalculate accurately and persist on refresh. | `[ ]` |
| **UAT-7.8** | **Quiet Calendar Deadline Marker** | Set a near-term target date on a Savings goal or Debt, then check `Planner → Calendar`. | Finance deadline appears as a quiet, non-intrusive marker on that calendar date. | `[ ]` |

---

## Batch 8 — Space 5 (Part A): Keepsakes → `Private Diary 🔒` & Music Clip Scrubber
*Goal: Verify server-backed PIN security, fast auto-reading AI, diary-first multilingual songs, and the Instagram-style music clip scrubber.*

| ID | Feature / Area | Steps to Execute | Expected Result | Status |
| :--- | :--- | :--- | :--- | :---: |
| **UAT-8.1** | **PIN Unlock (Keyboard + Keypad)** | Open `Keepsakes → Diary`. Enter your 4-digit PIN using your **physical keyboard** (`0–9`, `Numpad`, `Backspace`), then lock and unlock again by clicking the **on-screen keypad**. | Both keyboard typing and clicking buttons unlock immediately without needing to click a hidden input box. | `[ ]` |
| **UAT-8.2** | **PIN Lockout & Forgot PIN Recovery** | Enter 5 wrong PINs to verify lockout timer; then test **Forgot PIN** with your account password to set a new PIN. | Lockout prevents brute-forcing; password-verified PIN reset succeeds and **preserves all existing encrypted diary entries**. | `[ ]` |
| **UAT-8.3** | **Manual Lock & Mood Pre-Fill Banner** | Click **Lock** in Diary header, then unlock and start a new entry when an Energy & Cycle mood was logged today. | Manual lock hides entries immediately; one-way Energy mood banner gently suggests today's mood for new drafts without altering saved entries. | `[ ]` |
| **UAT-8.4** | **Diary CRUD, Search & Mood Filter** | Create a new entry with custom date, save, edit it, filter by mood, search by keyword, and delete a test entry. | Date input fits cleanly, encrypted save/load works seamlessly, and search/filter/delete all respond cleanly. | `[ ]` |
| **UAT-8.5** | **Fast Auto-Read AI Diary Mood** | Write 5+ words in English, Tagalog, or Taglish (e.g., happy/yearning/tired note) and stop typing for ~1 second without clicking anything. | Automatically reads your entry within ~1s, sets an accurate mood + language tag, and displays a warm 1-line reflection; manual re-read button also works. | `[ ]` |
| **UAT-8.6** | **Diary-First Multilingual Song Suggestions** | Click **Find songs for this note**. Review the 6 songs and test all 1-tap language pills (`Global Mix`, `OPM`, `English`, `Korean`, `Chinese`, `Japanese`) plus the live search bar. | Songs match the **diary entry's exact story & emotion first** (taste is secondary); non-English Korean/Chinese/Japanese/OPM songs load cleanly; karaoke/covers are filtered out. | `[ ]` |
| **UAT-8.7** | **AI Taste Learning Controls** | Click **More like this (❤️)** on a song, **Not my vibe (👎)** on another, tap **Fresh picks**, and inspect **Taste hint (secondary)**. | Disliked song disappears immediately and won't be re-suggested; Fresh picks returns 6 new tracks; taste profile saves cleanly. | `[ ]` |
| **UAT-8.8** | **Instagram-Style Music Clip Scrubber (`Pick part`) & Spotify Full Song** | Click **Pick part** on a song. Switch across the single-row pills (`Album cover`, `Live snippet`, `Music only`), tap `15` to cycle `15s → 10s → 30s`, drag the framed box across the horizontal 42-bar waveform, and click **Play / Stop**. *(Optional: connect **Spotify Premium** on `127.0.0.1:3000` to scrub the full 3–4 min track.)* | Zero giant lyrics wall; all 3 style pills sit on 1 crisp row; waveform window glides smoothly; plays live 30s preview (or full-song Spotify clip when connected) and loops cleanly inside your selected window. | `[ ]` |
| **UAT-8.9** | **Featuring-Artist Audio Preview Lookup** | Search a track with featuring/collaboration artists (`feat.` / `&`) and open **Pick part**. | Resolves real album cover artwork and playable 30-second audio preview via `GET /api/song-preview` (or full Spotify track when connected). | `[ ]` |
| **UAT-8.10** | **Attached Song Player & Entry Save** | Click **Done** in the clip scrubber, test Play/Pause/Seek, **Edit clip**, **Open full**, **Change**, and **Remove** inside `AttachedSongPlayer`, then save the diary entry and reload. | Spinning vinyl shows real album art, selected clip range highlights on the progress bar (replaying your full-song Spotify clip when connected), and the attached song + chosen clip persist after saving and refreshing. | `[ ]` |

---

## Batch 9 — Space 5 (Part B): Keepsakes → `Unlocked Photo Bookshelf`
*Goal: Verify unlocked access, Shelf of Years, book customization, 5-photo/day calendar memories, Flip Book, and 2-step day deletion.*

| ID | Feature / Area | Steps to Execute | Expected Result | Status |
| :--- | :--- | :--- | :--- | :---: |
| **UAT-9.1** | **Unlocked Access & Shelf of Years** | Open `Keepsakes → Bookshelf` (while Diary is locked). Inspect the **Shelf of Years** horizontal spine rack and year switcher. | Opens immediately with **NO PIN**; active month spine auto-scrolls into view cleanly. | `[ ]` |
| **UAT-9.2** | **Customize Monthly Book** | Click **Customize Book**, change the cover title, spine color/texture, and favorite quote, save, and refresh. | Customized spine appearance and quote update immediately and persist after reload. | `[ ]` |
| **UAT-9.3** | **Monthly Photo Calendar & Day Memory Editor** | Click any day on the monthly calendar. Inspect the date header, caption input, and sticker selector. | Date header stays single-line (even on mobile), stickers align in a crisp 5×2 grid, and there is no stray `—` dash when no sticker is selected. | `[ ]` |
| **UAT-9.4** | **Photo Uploads, WebP Compression & 5/Day Cap** | Upload 1–5 photos to a single day, mark a favorite heart, save, then try adding a 6th photo. | Photos compress quickly to crisp WebP previews, display cleanly on the calendar tile, and gracefully enforce the 5 photos/day cap. | `[ ]` |
| **UAT-9.5** | **Flip-Through Photo Book & Lightbox** | Click **Open Flip Book**. Switch frames (`Instant Print`, `Postage Stamp`, `Clean Minimal`), toggle **Favorites only**, open a photo in **Lightbox**, and close with `Escape`. | Flip Book compiles all day photos cleanly; all 3 frame styles render neatly; Lightbox opens sharp full-size photos. | `[ ]` |
| **UAT-9.6** | **2-Step Delete Day Memory** | Re-open a day containing photos + caption, click **Delete Day Memory** at the bottom, confirm the 2nd prompt, and check both Calendar and Flip Book. | Cleanly deletes that day's entry and attached photos from both the calendar grid and Flip Book with zero ghost thumbnails. | `[ ]` |

---

## Batch 10 — Mobile, Warm Dark Mode Sweep, Accessibility & Security Smoke
*Goal: Confirm phone-like responsiveness, full Warm Dark Mode contrast, keyboard accessibility, resilience, and privacy guarantees.*

| ID | Feature / Area | Steps to Execute | Expected Result | Status |
| :--- | :--- | :--- | :--- | :---: |
| **UAT-10.1** | **Mobile Floating 5-Icon Capsule Dock (`390×844`)** | Resize Chrome to `390×844` (Phone mode) and tap all 5 icons on the bottom floating capsule dock. | Every space fits cleanly with **zero horizontal page scroll**; content scrolls comfortably clear of the bottom dock. | `[ ]` |
| **UAT-10.2** | **Mobile Drawers & Modals (`390×844`)** | On `390×844`, open **Sunday Reset**, **Song Suggestions**, **Music Clip Scrubber**, **Settings & data**, and **Day Memory Editor**. | All modals/sheets fit inside mobile screen bounds with scrollable bodies and reachable primary action buttons. | `[ ]` |
| **UAT-10.3** | **Warm Dark Mode Full 5-Space Sweep** | Enable Warm Dark Mode and inspect: Overview sticky note & Chesty, Planner Bible Verse & Habits, Energy & Cycle buttons, Finances charts & Debt/Wallet cards, Diary dot-grid & Bookshelf. | Zero unreadable dark-on-dark or light-on-light buttons/icons/text across every space. | `[ ]` |
| **UAT-10.4** | **Keyboard Accessibility** | Navigate primary buttons via `Tab`, close open modals via `Escape`, use `ArrowLeft`/`ArrowRight`/`Space` on the Music Clip Scrubber, and `Ctrl+Enter` on the Daily Affirmation sticky note. | Visible focus rings appear consistently and keyboard shortcuts work as expected. | `[ ]` |
| **UAT-10.5** | **Empty & Offline Fallback Resilience** | Open a date/month with zero tasks, expenses, or photos, and check behavior if a track lacks a catalog preview or AI is temporarily unreachable. | Friendly empty states and graceful fallbacks render cleanly without crashing the page. | `[ ]` |
| **UAT-10.6** | **Hard Refresh Persistence** | Press `Ctrl+Shift+R` after saving changes across Overview, Planner, Habits, Energy, Finances, Diary, and Bookshelf. | All saved changes remain intact with no silent reverts. | `[ ]` |
| **UAT-10.7** | **Privacy & Security Smoke Check** | Verify Private Diary requires PIN again after locking/new session, Discrete Mode masks sensitive numbers/notes, and exported JSON contains no PIN hashes or secret keys. | Privacy boundaries hold strictly across unlocked (`Checklist`, `Bookshelf`) vs. PIN-locked (`Diary`) spaces. | `[ ]` |

---

## 3. Issue & Feedback Log Template

When testing a batch, you can report results back in this simple format:

```text
Batch [Number]: Pass / Issues found
- [UAT-X.Y] What happened vs. what I expected (+ optional screenshot)
- Preference / feel tweak: (optional styling or wording notes)
```
