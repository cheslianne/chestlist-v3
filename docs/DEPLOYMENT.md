# Deployment & Operations

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Last Updated:** 2026-12-14

---

## 1. Environments

| Environment | App + BFF Server Host | Database, Auth & Storage |
|---|---|---|
| **Local Dev** | `http://localhost:3000` (`npm run dev` via `tsx server.ts` + Vite middleware) | Dev/Local Supabase (or `VITE_ENABLE_DEMO_MODE=true`) |
| **Staging** | Render Preview / Docker container (`npm ci && npm run build` → `node dist-server/server.mjs`) | Dedicated Staging Supabase project (separate buckets & keys) |
| **Production (Live on Render)** | **Render** Web Service (`render.yaml` Blueprint or multi-stage `Dockerfile`, `NODE_ENV=production`, `healthCheckPath: /api/health/ready`, same-origin SPA + API for `HttpOnly` Diary cookies) | Supabase project (PostgreSQL 15+ RLS + PL/pgSQL RPCs + Private Storage buckets) |

---

## 2. Private Supabase Storage Provisioning

Provision **three private buckets** (never public!) with strict per-user `storage.objects` RLS (`(storage.foldername(name))[1] = auth.uid()::text`):
1. `exports` — JSON/CSV exports & Calm Reset snapshots (purged hourly after 15-min TTL).
2. `vision` *(Phase C)* — Vision Board & optional Habit images (`image/webp`, `<= 500 KB`).
3. `memories` *(Phase E)* — Bookshelf full WebP photos (`<= 500 KB`) and `320px` thumbnails (`<= 80 KB`).

---

## 3. CI/CD Pipeline & Scheduled Jobs

### 3.1 CI Workflow (`.github/workflows/ci.yml` — Add in Phase A)
Every PR & push to `main` runs: `npm ci` → `typecheck` → `lint` → `format:check` → `test` (unit) → `test:integration` (including `100%` RLS isolation) → `build` → `npm audit --audit-level=high --omit=dev`.

### 3.2 Fixing `.github/workflows/keep-alive.yml`
Replace the broken 2-line raw `curl` in `.github/workflows/keep-alive.yml` with a valid GitHub Actions cron pinging `/api/health/ready` every 5 days whenever running on Supabase free tier.

### 3.3 Production Cron Jobs (`X-Jobs-Secret`)
- **Weekly Rollover & Sunday Reset Auto-Close:** Hourly at `:01` (finalizes Finance week cutoff when user's local timezone crosses Monday `00:00` after Sunday Reset Day, persisting `weekly_reviews` & opening next week's budget idempotently).
- **Debt Reminder Scan:** Hourly at `:05` (evaluates `09:00` local time, deduplicated via `dedupe_key`).
- **Huawei Health Periodic Sync *(Phase F)*:** Every 4 hours (refreshes expiring tokens & pulls latest sleep/activity summaries for connected users).
- **Storage & Account Cleanup:** Hourly at `:30` (purges expired `exports > 15m`; daily purges `profiles.deleted_at > 30 days` across Postgres and all 3 Storage buckets).

---

## 4. Deploy & Rollback Runbook

1. **Deploy:** Verify green CI → apply forward-only `supabase/migrations/` on Staging then Production → verify `rowsecurity = true` on every `public.*` table → build & deploy container (`npm ci && npm run build`) → run smoke tests (`/api/health/ready`, `401` on unauth `/api/*`, login, Overview, Diary PIN lock, Finance write).
2. **Rollback:** Instant container revision rollback (`< 2 min`) on Railway / Cloud Run; prefer expand-first forward-fix SQL migrations over destructive `DROP` rollbacks; use Supabase PITR/backup restore for catastrophic corruption; rotate compromised secrets immediately and invalidate sessions.

---

## 5. Production Launch Checklist

- [ ] All Phase A P0/P1 security items resolved and passing `rls-isolation.test.ts`.
- [ ] All 3 private Supabase Storage buckets provisioned with per-user RLS.
- [ ] Production env vars validated in secret manager (`VITE_ENABLE_DEMO_MODE` disabled).
- [ ] Automated DB backup or scheduled export verified on Staging.
- [ ] Privacy Policy & Terms live before inviting friends beyond personal use (RA 10173).
- [ ] External provider settings verified (Gemini, Deezer/Spotify, and Huawei AppGallery Connect Developer Sandbox/Personal Mode before enabling Phase F OAuth).
- [ ] Uptime monitor, PII-scrubbed Sentry, and cron failure alerts active.
