# Database Design

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Last Updated:** 2026-12-08

Single source of truth for the Supabase PostgreSQL schema, RLS policies, constraints, indexes, sensitive-data classification, and migrations.

---

## 1. Engine & Conventions

- **Engine:** Supabase PostgreSQL 15+ (`pgcrypto` enabled).
- **Primary Keys:** `id uuid PRIMARY KEY DEFAULT gen_random_uuid()` (1:1 user tables use `user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`).
- **Naming:** `snake_case` plural tables, `snake_case` columns, `*_centavos bigint` for all PHP money, UTC `timestamptz` for timestamps, `date` (`YYYY-MM-DD`) for user-local calendar dates (`Asia/Manila` default).
- **Mandatory RLS:** Every `public.*` table MUST execute `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` in the same migration that creates it.

---

## 2. Schema Drift Audit (Current `supabase/schema.sql` Fixes Required in P0)

1. **Add Missing Queried Tables:** `categories`, `subcategories`, `learned_category_rules` (already queried by `src/api.ts`, missing from `schema.sql`).
2. **Remove Deprecated / Prohibited Elements (`ADR-007`):** Drop unused duplicate `public.expenses` table and drop `accounts.account_number` (`last4` max 4 digits only).
3. **Isolate Diary Security (`ADR-006`):** Move `notes_pin_*` off client-readable `profiles` into server-only `notes_security` + `notes_unlock_sessions`; encrypt diary body into `body_ciphertext`.

---

## 3. Complete Table Catalog

### 3.1 Identity, Preferences & Security
- **`public.profiles`** *(Exists — Harden in P0)*: `id uuid PK`, `email`, `display_name`, `avatar_key`, `theme` (`sand-terracotta` default / `blush-espresso` / `pistachio-cream` / `honeybee-amber` / `sakura-blossom`; P0 migration remaps legacy v3 values `blush→blush-espresso`, `sage→pistachio-cream`, `sky→sand-terracotta`, `lavender→sakura-blossom`), `color_mode` (`light` default; `dark` enabled in Phase D per `ADR-025`), `discrete_mode` (`boolean DEFAULT false` — masks `₱` balances & uses neutral cycle copy on Overview per `ADR-023`), `show_finance_on_calendar` (`boolean DEFAULT true` — quiet cross-space markers per `ADR-022`), `week_start_day` (`monday` default; Sunday always Reset Day), `icon_pack_mood`, `icon_pack_weather`, `icon_pack_tree`, `spending_style`, `song_language` (`OPM`/`Western`/`Mixed`), `timezone` (`Asia/Manila`), `locale` (`en`/`fil`), `use_subcategories`, `auto_read_mood_on_save`, `onboarding_completed_at`, `created_at`, `deleted_at` (30-day purge grace).
- **`public.user_preferences`**: `user_id PK`, `quiet_hours_start`, `quiet_hours_end`, `notify_email`, `notify_push`, `overdue_nudge_enabled` (`false`), `notification_toggles jsonb`.
- **`public.notes_security`** *(Service-Role ONLY — Zero Client RLS)*: `user_id PK`, `pin_hash` (Argon2id/scrypt), `failed_attempts`, `lockout_level`, `locked_until`, `pin_updated_at`, `passkey_unlock_enabled`.
- **`public.notes_unlock_sessions`** *(Service-Role ONLY)*: `id PK`, `user_id FK`, `token_hash UNIQUE`, `last_activity_at`, `expires_at` (10m sliding), `revoked_at`, `created_at`.

### 3.2 Finances (Unified Ledger, Wallet, Budgets, Savings, Debt)
- **`public.accounts`** *(Exists — Drop `account_number`)*: `id PK`, `user_id FK`, `name`, `nickname`, `type` (`bank`/`ewallet`/`digital_bank`/`cash_stash`), `connection_type` (`manual`/`sms_paste`/`csv_import`), `opening_balance_centavos bigint`, `last4 varchar(4)`, `card_color`, `text_color`, `icon`, `balance_confirmed_at timestamptz`, `is_archived`, `sort_order`, `created_at`.
- **`public.categories`** *(Add Migration `0002`)*: `id PK`, `user_id` (`NULL` = 13 system defaults), `key`, `label`, `icon`, `color`, `text_color` (`#3A2E33`), `sort_order`, `is_archived`, `created_at`.
- **`public.subcategories`** *(Add Migration `0002`)*: `id PK`, `category_id FK`, `user_id` (`NULL` = system default), `key`, `label`, `sort_order`, `is_archived`, `created_at`.
- **`public.learned_category_rules`** *(Add Migration `0002`)*: `id PK`, `user_id FK`, `keyword`, `category_id FK`, `subcategory_id FK`, `created_at`, `updated_at`. Unique `(user_id, keyword)`.
- **`public.transactions`** *(Exists — Unified Ledger Source of Truth)*: `id PK`, `user_id FK`, `account_id FK`, `to_account_id FK`, `type` (`expense`/`income`/`transfer`/`savings_deposit`/`debt_payment`/`adjustment`), `direction` (`in`/`out` for `adjustment` rows only, `NULL` for every other type; `income` is money in, other types are money out of `account_id`, and transfers also credit `to_account_id`. The API's `inflow`/`outflow` is mapped at the boundary by `toDbTransactionDirection` / `fromDbTransactionDirection` in `packages/domain/src/financeMappers.ts`), `amount_centavos bigint CHECK (> 0)`, `description`, `merchant`, `category`, `category_id FK`, `subcategory_id FK`, `category_confidence`, `subcategory_confidence`, `category_user_confirmed`, `goal_id FK`, `debt_id FK`, `split_parent_id FK`, `external_ref`, `source` (`manual`/`sms_paste`/`csv`/`system`), `tags text[]`, `note`, `occurred_at timestamptz`, `created_at`, `deleted_at`. Partial unique index `(user_id, external_ref) WHERE external_ref IS NOT NULL AND deleted_at IS NULL`.
- **`public.import_events`**: `id PK`, `user_id FK`, `source`, `parsed jsonb`, `status`, `raw_text_hash` (never raw SMS text), `created_at`.
- **`public.budgets`** & **`public.budget_category_limits`**: Weekly Monday–Sunday budgets (`UNIQUE (user_id, week_start)`), closed recap snapshots (`total_spent_centavos`, `closing_total_balance_centavos`, `recap_seen_at`), and per-category centavo limits.
- **`public.savings_goals`** & **`public.goal_deposits`**: Required `deadline >= start_date`, required `backing_account_id FK`, `container_skin` (`glass_jar`/`piggy_bank`/`treasure_chest`/`tin_can`), `target_centavos > 0`, `status`, `completed_at`, and atomic deposit rows (`transaction_id` optional link). `goal_deposits.kind` is `deposit` or `withdrawal` (ADR-062, migration `20261222000100`); amounts stay positive and a goal's saved total is deposits minus withdrawals.
- **`public.debts`** & **`public.debt_payments`**: `type` (`paylater`/`personal`/`loan`/`other`), `total_centavos > 0`, `due_date`, `due_time`, `reminders_enabled`, `paid_at`, `is_archived`, and payment history with overpayment check (`R-17`).

### 3.3 Planner, Tasks, Projects & Sunday Reset History *(Phase B & D)*
- **`public.projects`**: `id PK`, `user_id FK`, `title NOT NULL`, `life_area` (`finances`/`career`/`growth`/`health`/`relationships`/`home`), `color`, `target_date date`, `status` (`active`/`completed`/`archived`), `sort_order`, `created_at`.
- **`public.tasks`** *(Evolves `checklist_items` — Unlocked, Separated from Diary; since ADR-046 the only task list: Planner Top 3, checklist and Chesty all read it, and `checklist_items` is no longer written)*: `id PK`, `user_id FK`, `project_id FK` (nullable), `title NOT NULL`, `category` (`General`/`School Activity`/custom), `priority` (`very_high`/`high`/`medium`/`low`, default `medium`), `status` (`not_started`/`in_progress`/`done`), `was_started_before boolean`, `is_top_three boolean DEFAULT false`, `scheduled_date date` (nullable = `Inbox`), `due_date date`, `estimated_minutes integer`, `completed_at timestamptz`, `deferred_from_week date`, `sort_order integer`, `created_at`, `deleted_at`.
- **`public.daily_plans`**: `id PK`, `user_id FK`, `plan_date date NOT NULL`, `affirmation text`, `hydration_target integer DEFAULT 8`, `hydration_cups integer DEFAULT 0`, `daily_notes text`, `eod_win text`, `eod_gratitude text`, `eod_tomorrow_plan text`, `top_focus text`, `created_at`, `updated_at`. Unique `(user_id, plan_date)`.
- **`public.time_blocks`**: `id PK`, `user_id FK`, `plan_date date NOT NULL`, `task_id FK` (nullable), `title NOT NULL`, `life_area text`, `priority text`, `start_minute integer CHECK (0..1439)`, `end_minute integer CHECK (start_minute < end_minute AND end_minute <= 1440)`, `color text`, `source text DEFAULT 'manual' CHECK (source IN ('manual','ics_import','ai_plan'))`, `external_ics_uid text`, `is_completed boolean DEFAULT false`, `created_at`.
- **`public.focus_sessions`** *(Phase D — Day Dial & Planned vs. Actual)*: `id PK`, `user_id FK`, `time_block_id FK` (nullable), `task_id FK` (nullable), `label text`, `life_area text`, `started_at timestamptz`, `ended_at timestamptz`, `duration_seconds integer CHECK (> 0)`, `session_note text`, `created_at`.
- **`public.weekly_reviews`** *(Sunday Reset & Unaccomplished History — `R-38`, `R-39`)*:
  - `id PK`, `user_id FK`, `week_start date NOT NULL` (Monday), `reset_date date NOT NULL` (Sunday), `status` (`open`/`completed`), `tasks_completed_count int`, `tasks_unaccomplished_count int`, `unaccomplished_items jsonb NOT NULL DEFAULT '[]'` *(immutable snapshot: `[{ taskId, title, priority, disposition: 'moved_next_week' | 'inbox' | 'archived' }]`)*, `habit_completion_pct numeric(5,2)`, `avg_sleep_minutes int`, `top_mood text`, `total_spent_centavos bigint`, `closing_balance_centavos bigint`, `next_week_focus text`, `reflection_note text`, `completed_at timestamptz`, `created_at`. Unique `(user_id, week_start)`.

### 3.4 Habits & Growing Forest *(Phase C)*
- **`public.habits`**: `id PK`, `user_id FK`, `title NOT NULL`, `cadence` (`daily`/`weekly`/`monthly`/`yearly`), `weekly_goal_count integer` (e.g., `4` for goal-based streaks, `1..7`), `life_area text`, `icon text`, `color text`, `image_key text` (optional Storage key), `is_archived boolean DEFAULT false`, `sort_order integer`, `created_at`.
- **`public.habit_logs`**: `id PK`, `user_id FK`, `habit_id FK ON DELETE CASCADE`, `log_date date NOT NULL` (for weekly: week_start; monthly: month 1st; yearly: Jan 1st), `completed boolean DEFAULT true`, `duration_minutes integer` (optional habit time tracking), `note text`, `created_at`. Unique `(habit_id, log_date)`.
- **`public.monthly_learnings`**: `id PK`, `user_id FK`, `year int`, `month int CHECK (1..12)`, `learnings jsonb DEFAULT '[]'`, `habit_reflection text`, `mood_reflection text`, `reminders jsonb DEFAULT '[]'`, `updated_at`. Unique `(user_id, year, month)`.

### 3.5 Energy & Cycle: Sleep, Energy, Menstrual Cycle, Mood & Huawei Sync *(SPI — RA 10173)*
- **`public.daily_energy_logs`**: `id PK`, `user_id FK`, `log_date date NOT NULL`, `sleep_minutes integer CHECK (0..1440)`, `bedtime time`, `wake_time time`, `sleep_score integer CHECK (0..100)`, `sleep_stages jsonb` (`{ deepMin, lightMin, remMin, awakeMin }`), `resting_hr integer`, `stress_score integer`, `steps integer`, `energy_level text CHECK (energy_level IN ('rest','30','50','100'))`, `recommended_capacity_minutes integer`, `mood text` (1 of 10 canonical moods), `weather text`, `source text DEFAULT 'manual' CHECK (source IN ('manual','huawei_screenshot','webhook','huawei_api'))`, `created_at`, `updated_at`. Unique `(user_id, log_date)`.
- **`public.cycle_settings`** *(Opt-in SPI)*: `user_id PK`, `tracking_enabled boolean DEFAULT false`, `avg_cycle_length integer DEFAULT 28 CHECK (20..45)`, `avg_period_length integer DEFAULT 5 CHECK (2..10)`, `consent_accepted_at timestamptz`, `updated_at`.
- **`public.cycle_logs`** *(SPI)*: `id PK`, `user_id FK`, `period_start_date date NOT NULL`, `period_end_date date`, `notes_ciphertext text` *(AES-256-GCM encrypted if entered)*, `source text DEFAULT 'manual' CHECK (source IN ('manual','huawei_api'))` *(ADR-047; manual entries are never overwritten by Huawei)*, `created_at`. Unique `(user_id, period_start_date)`.
- **`public.health_sync_tokens`** *(Phase D — Service-Role ONLY, Zero Client RLS)*: `user_id PK`, `token_hash text UNIQUE` (SHA-256 hash of personal MacroDroid/Tasker webhook token), `token_prefix text`, `last_synced_at timestamptz`, `created_at`, `revoked_at`.
- **`public.health_integrations`** *(Phase F — Service-Role ONLY, Zero Client RLS)*: `id PK`, `user_id FK`, `provider text CHECK (provider IN ('huawei_health','webhook'))`, `status` (`connected`/`reconnect_required`/`disconnected`), `access_token_ciphertext text`, `refresh_token_ciphertext text`, `token_expires_at timestamptz`, `scopes text[]`, `last_synced_at timestamptz`, `created_at`, `updated_at`. Unique `(user_id, provider)`.
- **`public.calendar_feeds`** *(ADR-028 — Service-Role ONLY)*: `user_id PK`, `provider text DEFAULT 'google_ical'`, `url_ciphertext text NOT NULL` (AES-256-GCM secret iCal link), `events_ciphertext text` (AES-256-GCM JSON of events in the sync window), `event_count`, `calendar_name`, `last_synced_at`, `last_attempt_at`, `last_error`, `created_at`, `updated_at`. *ADR-029:* `provider` may also be `'google_api'`; then `url_ciphertext` holds the encrypted Google refresh token and `events_ciphertext` holds `{ events, calendars }` (migration `20261214000300_google_calendar_api.sql`).
- **`public.activity_categories`** *(ADR-048, RLS owner policies)*: `id PK`, `user_id FK`, `name text (1..40)`, `color text` (clay/sage/sky/butter/stone), `life_area text NULL`, `sort_order`, `is_archived`, `created_at`; unique `(user_id, lower(name))`. `habits.category` and `time_blocks.category` (text, by name) added in the same migration.
- **`public.daily_movement`** *(ADR-047 — Service-Role ONLY)*: `user_id FK`, `log_date date`, `steps`, `distance_meters`, `active_calories`, `active_minutes`, `active_hours`, `steps_goal`, `active_calories_goal`, `active_minutes_goal`, `active_hours_goal` (all nullable integers with range checks), `source text CHECK (source IN ('huawei_api','manual'))`, `updated_at`. PK `(user_id, log_date)`. RLS on, no client grants.
- **`public.fitness_activities`** *(ADR-027 — Service-Role ONLY)*: `id PK`, `user_id FK`, `activity_date date`, `kind text CHECK (kind IN ('walk','run','hike','cycle','other'))`, `start_at timestamptz`, `duration_minutes integer CHECK (1..1440)`, `distance_meters integer`, `steps integer`, `source text CHECK (source IN ('huawei_export','huawei_api','manual'))`, `external_id text`, `created_at`. Unique `(user_id, external_id)`. No GPS tracks are stored.
- **`public.fitness_settings`** *(ADR-027 — Service-Role ONLY)*: `user_id PK`, `daily_step_goal integer DEFAULT 5000 CHECK (1000..50000)`, `updated_at`.
- **`public.ai_energy_insights`**: `id PK`, `user_id FK`, `kind` (`day_plan`/`pattern_report`), `window_start date`, `window_end date`, `payload jsonb`, `applied boolean DEFAULT false`, `created_at`.

### 3.6 Compass: Life Compass, 6-Area Goals & Vision Board *(Phase C)*
- **`public.life_compass_items`**: `id PK`, `user_id FK`, `life_area` (`finances`/`career`/`growth`/`health`/`relationships`/`home`), `dimension` (`current_reality`/`ideal_vision`/`non_negotiable`/`challenge`/`opportunity`), `title NOT NULL`, `description text`, `icon text`, `sort_order integer`, `created_at`, `updated_at`.
- **`public.life_goals`** & **`public.life_subgoals`**: `life_goals` (`id PK`, `user_id FK`, `title`, `life_area`, `year int`, `month int` nullable for annual goals, `status` (`not_started`/`in_progress`/`achieved`), `target_date`, `created_at`); `life_subgoals` (`id PK`, `goal_id FK`, `user_id FK`, `title`, `completed boolean`, `sort_order`).
- **`public.vision_board_years`** & **`public.vision_board_images`**: `vision_board_years` (`user_id`, `year`, `word_of_year`, `yearly_focus`, `big_vision jsonb`, `non_negotiables jsonb`, `gratitude_intentions jsonb`, unique `(user_id, year)`); `vision_board_images` (`id PK`, `user_id FK`, `year int`, `month int` nullable for yearly board or `1..12` for monthly 2-image slots, `storage_key`, `caption`, `sort_order`).

### 3.7 Private Diary & Music *(PIN-Locked)*
- **`public.diary_entries`** *(Exists — Encrypt Body in P0)*: `id PK`, `user_id FK`, `title`, `date`, `body_ciphertext` (**AES-256-GCM**), `word_count`, `mood`, `mood_source`, `detected_language`, `ai_energy`, `ai_themes text[]`, `ai_summary`, `analyzed_hash`, `location` (off by default), `stickers jsonb`, `attached_song jsonb`, `created_at`, `updated_at`, `deleted_at`.
- **`public.song_suggestion_runs`** & **`public.song_feedback`**: Per-note cached song recommendation runs and user `picked`/`skipped` preference signals.

### 3.8 Bookshelf & Monthly Photo Calendar *(Phase E — Unlocked)*
- **`public.memory_books`**: `id PK`, `user_id FK`, `year int NOT NULL`, `month int CHECK (1..12)`, `title text` (default `"October 2026"`), `spine_color text`, `spine_pattern text`, `favorite_quote text`, `created_at`. Unique `(user_id, year, month)`.
- **`public.memory_days`**: `id PK`, `user_id FK`, `book_id FK ON DELETE CASCADE`, `memory_date date NOT NULL`, `accent_color text`, `sticker_key text`, `frame_style text DEFAULT 'instant_print' CHECK (frame_style IN ('instant_print','postage_stamp','clean_minimal'))`, `caption text` (`<= 280` chars), `is_favorite boolean DEFAULT false`, `created_at`, `updated_at`. Unique `(user_id, memory_date)`.
- **`public.memory_photos`**: `id PK`, `user_id FK`, `day_id FK ON DELETE CASCADE`, `storage_key text NOT NULL`, `thumb_key text NOT NULL`, `width int`, `height int`, `byte_size int CHECK (<= 512000)`, `sort_order int CHECK (sort_order BETWEEN 0 AND 4)` *(enforces max 5 photos/day — `R-47`)*, `created_at`.

### 3.9 Operations & Companion
- `notifications` (`UNIQUE dedupe_key`), `export_jobs`, `calm_reset_snapshots`, `idempotency_keys`, `audit_log` *(Service-Role only)*, `ai_usage_log` *(Service-Role only — zero user content)*, and Phase F Companion tables (`companion`, `reward_events`, `closet_items`, `user_inventory`).

---

## 4. Sensitive Data Classification (RA 10173)

| Data Domain | Classification | Protection |
|---|---|---|
| Diary text (`diary_entries.body_ciphertext`) | Highly Confidential | AES-256-GCM at rest (`DIARY_ENCRYPTION_KEY`) + 10m PIN unlock session; strictly one-way mood isolation (`ADR-021`) |
| Menstrual cycle (`cycle_logs`, `cycle_settings`) & Sleep biometrics (`daily_energy_logs`) | **RA 10173 Sensitive Personal Information (SPI)** | Explicit opt-in consent, strict RLS, encrypted cycle notes, zero logging, export/delete rights |
| Notes PIN (`notes_security`) & Huawei OAuth tokens (`health_integrations`) | Secret Credentials | Server-only tables (zero client RLS); Argon2id/scrypt & AES-256-GCM encrypted |
| Bookshelf / Vision photos (`memories`, `vision` buckets) | Personal Media | Client EXIF GPS strip, WebP compressed, private bucket RLS, short-lived signed URLs |
| Bank logins, MPINs, OTPs, full account/card numbers, raw SMS | **Prohibited** | Never collected, accepted, or stored |

---

## 5. Key Indexes & Migration Rules

- **Core Indexes:** `(user_id, occurred_at DESC)` on `transactions`, partial unique `(user_id, external_ref)` on `transactions`, `(user_id, scheduled_date)` & `(user_id, status)` on `tasks`, `(user_id, plan_date)` on `time_blocks`, `(habit_id, log_date)` on `habit_logs`, `(user_id, log_date DESC)` on `daily_energy_logs`, `(user_id, period_start_date DESC)` on `cycle_logs`, `(user_id, memory_date)` on `memory_days`, `(user_id, week_start)` on `weekly_reviews` and `budgets`.
- **Atomic PL/pgSQL Finance RPCs (`20261215000200_atomic_finance_rpcs.sql`):** `SECURITY INVOKER` + locked `search_path` + `FOR UPDATE` row-locked ACID functions (`compute_account_balance_centavos`, `record_goal_deposit_atomic`, `record_debt_payment_atomic` enforcing `R-17` overpayment prevention, `adjust_account_balance_atomic`) preserving strict PostgreSQL RLS. Also adds `accounts.last_confirmed_date text` (set together with `balance_confirmed_at` on adjustment). Checked against the live schema and exercised on a local Postgres 16 copy of it on 2026-12-16.
- **Migration Rules:** Forward-only timestamped SQL under `supabase/migrations/`; every new table enables RLS in the same file; expand-first before dropping columns; verified against CI Postgres + RLS isolation test suite before merge.

### `daily_checkins` (ADR-030, migration `20261214000400_daily_checkins.sql`)
One row per `(user_id, log_date)`. Columns: `sleep_quality`, `energy` (1–5); `emotions text[]` (≤3 of the 11 mood keys); `cried_count`; `water_glasses`; `screen_time_minutes`; `habit_studied|prayed|read`; `moment_friends|new_place|fast_food`; `priorities_total|done`; `private_ciphertext` (AES-256-GCM JSON: priorities, positive, song, bookTitle); `morning_done_at`, `night_done_at`, timestamps. RLS on, no anon/authenticated access (server-only).

### ADR-031 (migrations `20261214000500_focus_categories.sql`, `20261214000600_achievements_cravings.sql`)
- `focus_sessions.category` text null, check in (`studies`, `work`, `learning`).
- `achievements`: `title`, `kind`, `achieved_on`, `proof_url` (https, server-checked), `note_ciphertext` (AES-256-GCM). Server-only.
- `cravings`: `item`, `price numeric(12,2)`, `wanted_on`, `status` (`waiting`|`bought`|`resisted`), `decided_on` (null only while waiting). Server-only.

### `future_letters` (ADR-032, migration `20261214000700_future_letters.sql`)
Primary key `(user_id, year)`; `body_ciphertext` (AES-256-GCM), `written_on`, `opens_on` (December 1). Server-only.

## Reminders (ADR-039)

Server-only tables (RLS on, `anon`/`authenticated` revoked): `reminder_settings` (user_id, settings jsonb), `push_subscriptions` (encrypted subscription, endpoint_hash unique, failure_count), `reminder_log` (user_id + reminder_key, sent_at), `app_secrets` (name, value: cron token, encrypted VAPID keys). pg_cron job `chestlist-reminders` runs every 5 minutes. Migration `20261214000800_reminders.sql`.

## First-use setup (ADR-040)

`profiles.setup_completed_at` (timestamptz, null until setup is finished or skipped) and `profiles.water_goal_cups` (smallint, default 8, 1–20). Migration `20261214000900_first_use_setup.sql`.

## Habit pick days (ADR-041)

`habits.days_of_week smallint[]`: due weekdays for daily habits (0 = Sunday); null = every day. Migration `20261214001000_habit_days.sql`.

- **`vision_board_years.board_photo_key`** *(ADR-051)*: `text`, nullable, must match `<user_id>/vision/<year>-<uuid>.webp`; the photo lives in the private `memories` bucket. `savings_goals.container_skin` also accepts `bamboo` (ADR-052).
- **`debts.installment_count`** *(ADR-053)*: `smallint`, nullable, 1–120; drives exact installment cups.
- **`achievements.proof_photo_key`** *(ADR-063)*: optional key of a WebP proof photo in the private `memories` bucket (`<userId>/achievements/<achievementId>-<uuid>.webp`); covered by the existing owner-only RLS on `achievements`.
- **`projects.goal_id`** *(ADR-063)*: optional link to `life_goals(id)`, `on delete set null`; the API checks the goal belongs to the same user. Covered by the existing owner-only RLS on `projects`.
- **Library** *(ADR-064, migration `20261222000500_library_learning_bucket.sql`)*: `books` (title, author, total_pages, current_page, status want/reading/finished/dropped, started_on, finished_on, rating 1–5), `reading_logs` (pages per book per day, `unique (book_id, log_date)`), `book_quotes`, `reading_goals` (`primary key (user_id, year)`). Owner-only RLS on all four.
- **Learning** *(ADR-064)*: `courses` (url must start with https://, status planned/in_progress/paused/done), `course_modules` (done, done_on, sort_order), `learning_logs` (minutes per course per day, `unique (course_id, log_date)`). Owner-only RLS on all three.
- **Bucket list** *(ADR-064)*: `bucket_items` (category travel/experience/learn/create/give/other, target_year, cost_centavos, `savings_goal_id` → `savings_goals(id) on delete set null`, done, done_on, note, photo_key in the private `memories` bucket). Owner-only RLS.
- **`meal_plans`, `grocery_items`** *(ADR-063)*: owner-only RLS on both; one plan per user, day and slot (`unique (user_id, meal_date, slot)`, slot is breakfast, lunch, merienda, dinner or midnight_snack); grocery prices are whole centavos, 0 to ₱1,000,000. Eaten meals are not stored here; they come from Food › Breakfast / Lunch / Dinner expenses.
- **`routines`, `routine_items`, `routine_item_checks`** *(ADR-056)*: owner-only RLS on all three; items cascade with their routine, ticks cascade with their item; one tick row per item per day (`primary key (item_id, check_date)`).

### `usage_counters` (ADR-059, migration `20261218000500_usage_counters.sql`)
Server-only daily counters per account. Columns: `user_id` (→ `auth.users`, cascade), `day` (Manila date), `kind` (`'ai'`), `count`, `updated_at`; primary key (`user_id`, `day`, `kind`). RLS on with no client policies; `anon`/`authenticated` have no grants. `consume_usage(p_user_id, p_day, p_kind, p_limit)` adds one use if under the limit and returns the new count, or `-1` at the limit; execute is granted to `service_role` only.

