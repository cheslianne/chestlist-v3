# Deployment & Operations

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Last Updated:** 2026-12-22

---

## 1. Environments

| Environment | App + BFF Server Host | Database, Auth & Storage |
|---|---|---|
| **Local Dev** | `http://localhost:3000` (`npm run dev` via `tsx apps/api/src/server.ts` + Vite middleware from `apps/web`) | Dev/Local Supabase (or `VITE_ENABLE_DEMO_MODE=true`) |
| **Staging** | Render Preview / Docker container (`npm ci && npm run build` → `node apps/api/dist/server.mjs`) | Dedicated Staging Supabase project (separate buckets & keys) |
| **Production (Live on Render)** | **Render** Web Service (`render.yaml` Blueprint or multi-stage `Dockerfile`, `NODE_ENV=production`, `healthCheckPath: /api/health/ready`, same-origin SPA + API for `HttpOnly` Diary cookies) | Supabase project (PostgreSQL 15+ RLS + PL/pgSQL RPCs + Private Storage buckets) |

---

## 2. Private Supabase Storage Provisioning

One private bucket, **`memories`** (never public), with strict per-user `storage.objects` RLS (`(storage.foldername(name))[1] = auth.uid()::text`), created by migration `20261209000600`. It holds WebP photos (`<= 500 KB`) and thumbnails for the Bookshelf, the vision board, achievement proofs and the bucket list. The `exports` and `vision` buckets from earlier drafts were never created.

---

## 3. CI/CD Pipeline & Scheduled Jobs

### 3.1 CI Workflow (`.github/workflows/ci.yml` — Add in Phase A)
Every PR & push to `main` runs: `npm ci` → `typecheck` → `lint` → `format:check` → `test` (unit) → `test:integration` (including `100%` RLS isolation) → `build` → `npm audit --audit-level=high --omit=dev`.

### 3.2 Supabase Keep-Alive (`.github/workflows/keep-alive.yml`)
Runs every 3 days and reads one row from `public.categories` so a Free-plan Supabase project is never paused for inactivity. Needs two GitHub Actions repository secrets: `SUPABASE_URL` and `SUPABASE_ANON_KEY` (the public anon key). Without them the job skips itself and logs why.

### 3.3 Scheduled Jobs: Not Required for the Current Feature Set (verified 2026-12-12)
Earlier drafts planned four `X-Jobs-Secret` cron jobs. None exist in the code, and none are needed today:
- **Weekly budget week & Sunday Reset:** the current week is computed from the date whenever the app loads (Sunday `23:59:59 Asia/Manila` cutoff), and the `weekly_reviews` snapshot is written when the user finishes Sunday Reset (`POST` in `server/routes/planner.ts`). Nothing has to "close" a week in the background.
- **Debt reminders:** shown in-app when the user opens Chestlist (due today, or within 3 days). There are no push or email reminders yet; those arrive with the deferred PWA + Web Push item.
- **Storage cleanup:** only the private `memories` bucket is used. There are no `exports` or `vision` buckets to purge.
- **Huawei periodic sync:** no cron needed. The app syncs the last 3 days each time it opens (server-side 15-minute cooldown; 6 hours after Huawei answers 403, while Health Kit access is under review). Huawei OAuth stays disabled until `HUAWEI_CLIENT_ID`, `HUAWEI_CLIENT_SECRET`, `HUAWEI_REDIRECT_URI` (`https://chestlist.onrender.com/api/v1/integrations/huawei/callback`) and `HEALTH_TOKEN_ENCRYPTION_KEY` are set on Render.
- **Google Calendar sign-in (ADR-029):** in Google Cloud Console enable the Google Calendar API, add the scopes `calendar.calendarlist.readonly` and `calendar.events.readonly`, add the redirect URI `https://chestlist.onrender.com/api/v1/integrations/google-calendar/callback` to the Web client, and publish the app ("In production"). On Render set `GOOGLE_CALENDAR_CLIENT_ID` and `GOOGLE_CALENDAR_CLIENT_SECRET` (`GOOGLE_CALENDAR_REDIRECT_URI` is optional; it defaults to `APP_URL` + the path above). Without them, Planner offers only the iCal link.
Add a job only when a feature needs background work (e.g. push reminders or self-service account deletion).

### 3.4 Live Environment (2026-12-12)
- **Host:** Render free web service `chestlist` (Singapore), deploys `main` automatically. Build `npm ci --include=dev && npm run build`, start `npm start`, health check `GET /api/health`. Settings mirror `render.yaml`.
- **Auto-deploy:** requires Render's GitHub access to `cheslianne/chestlist-v3` (Account Settings -> Git Deployment Credentials). If a push is not picked up, trigger a manual deploy from the Render dashboard.
- **URL:** `https://chestlist.onrender.com`
- **Keep-awake:** a Supabase `pg_cron` job (`keep-render-awake`, migration `20261213000100`) calls `/api/health` via `pg_net` every 10 minutes, so the free Render service does not sleep and the Free-plan Supabase project stays active. (A GitHub Actions schedule was tried first but never ran.) Check it with `select * from net._http_response order by id desc limit 5;`.
- **Database:** Supabase Free project `chestlist` (`cguarejtamdaeceyvfoh`), all migrations in `supabase/migrations/` applied.
- **Why Render:** Railway's Free plan allows one project after the trial, which is kept for eSaka. `railway.json` remains for reference only.
- Social sign-in buttons are hidden unless listed in `VITE_ENABLED_OAUTH_PROVIDERS` (e.g. `google`) **and** enabled in Supabase -> Authentication -> Sign In / Providers.

## 4. Deploy & Rollback Runbook

1. **Deploy:** Verify green CI → apply forward-only `supabase/migrations/` on Staging then Production → verify `rowsecurity = true` on every `public.*` table → build & deploy container (`npm ci && npm run build`) → run smoke tests (`/api/health/ready`, `401` on unauth `/api/*`, login, Overview, Diary PIN lock, Finance write).
2. **Rollback:** In the Render dashboard, open the `chestlist` service and roll back to the last good deploy; prefer expand-first forward-fix SQL migrations over destructive `DROP` rollbacks; use Supabase PITR/backup restore for catastrophic corruption; rotate compromised secrets immediately and invalidate sessions.

---

## 5. Production Launch Checklist

- [ ] All Phase A P0/P1 security items resolved and passing `rls-isolation.test.ts`.
- [x] Private `memories` bucket provisioned with per-user RLS.
- [ ] Production env vars validated in secret manager (`VITE_ENABLE_DEMO_MODE` disabled).
- [ ] Automated DB backup or scheduled export verified on Staging.
- [ ] Privacy Policy & Terms live before inviting friends beyond personal use (RA 10173).
- [ ] External provider settings verified (Gemini, Deezer/Spotify, and Huawei AppGallery Connect Developer Sandbox/Personal Mode before enabling Phase F OAuth).
- [ ] Render errors and Supabase advisors checked weekly (error tracking and alerts are planned, not set up).
