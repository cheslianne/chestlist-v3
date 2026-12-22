# Observability

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Last Updated:** 2026-12-22

Focused on **financial accuracy, Sunday Reset & cron reliability, AI latency/cost visibility, Storage quota hygiene, and strict RA 10173 PII/SPI redaction**.

> **What exists today (Dec 22, 2026):** `[Chestlist][Module]` console logs, Render logs and metrics, Supabase logs and advisors, `/api/health` and `/api/health/ready`, and `usage_counters` for daily AI use. **Not set up:** `pino`, Sentry, alerts, `audit_log`, `ai_usage_log`. Items marked *(planned)* below are targets.

---

## 1. Structured Logging

- **Format:** `[Chestlist][Module]` console logs. Single-line JSON (`pino`) with `requestId` *(planned)*.
- **Must Log:**
  - `5xx` errors, unhandled rejections, upstream failures (`502/503/504`).
  - Security & portability events in `audit_log` *(planned)*: `login`, `logout`, `pin_set`, `pin_unlock`, `pin_lockout`, `pin_reset`, `cycle_consent_updated`, `huawei_connected`, `huawei_disconnected`, `export_requested`, `calm_reset`, `account_delete`.
  - Content-free AI telemetry in `ai_usage_log` *(planned)*: `feature` (`categorize_expense`, `analyze_note`, `suggest_songs`, `huawei_screenshot_vision`, `energy_day_plan`, `energy_patterns`), `model`, `promptTokens`, `candidateTokens`, `totalTokens`, `latencyMs`, `status`.
  - Scheduled job summaries: `weekly_rollover`, `debt_reminders`, `huawei_sync`, `cleanup` (counts, duration, status).
- **STRICT NEVER-LOG LIST (RA 10173 SPI + Security):**
  - Passwords, Diary PINs, hashes, JWTs, cookies, API/encryption keys, Huawei OAuth tokens.
  - Diary bodies/titles, menstrual cycle start/end dates or cycle notes, sleep/HR/stress biometric numbers tied to identity, raw uploaded Huawei screenshots, raw pasted SMS messages, Bookshelf photo captions or signed Storage URLs.

---

## 2. Health Probes & Service Level Objectives (SLOs)

- `GET /api/health` (public fast liveness) & `GET /api/health/ready` (Supabase Postgres + required secrets check).

| Metric | Target SLO |
|---|---|
| API Availability | `>= 99.0%` monthly |
| HTTP 5xx Error Rate | `< 1.0%` over 5m window |
| Overview / Dashboard Read (p95) | `< 500ms` |
| Standard Mutations (p95) | `< 300ms` |
| AI Expense Categorize & Energy Day Plan (p95) | `< 2,500ms` |
| AI Diary Mood Analysis & Huawei Screenshot Vision (p95) | `< 5,000ms` |
| AI Song Curation & 14–60 Day Pattern Report (p95) | `< 12,000ms` |
| Sunday Reset / Monday Rollover & Reminder Job Success | `100%` (alert on any failure) |

---

## 3. Error Tracking, Storage & Alerts

- **Error Tracking *(planned)*:** Sentry (`SENTRY_DSN`) with `beforeSend` scrubbing stripping `Authorization`, cookies, and request bodies on `/api/v1/notes/*`, `/api/v1/energy-cycle/*`, `/api/v1/import/*`, and `/api/v1/bookshelf/*`.
- **Storage Hygiene (Phase E):** Track aggregate byte usage in the private `memories` bucket to confirm WebP compression stays within budget (`~200 KB` average/photo).
- **Alerts *(planned)*:**
  - Critical (P0): `/api/health/ready` fails 2 consecutive probes.
  - High (P1): `5xx > 2%` for 5m; Monday rollover / Sunday Reset job failure; Gemini `invalid_key` (`403`); Diary PIN lockout spike (`> 20` in 10m).
  - Medium (P2): Debt reminder failure; Huawei sync failure rate `> 25%`; daily AI token spend `> 2×` 7-day rolling average.
