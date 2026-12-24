# Security & Privacy Guidelines

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Last Updated:** 2026-12-22

Security and privacy are foundational product requirements — especially because Chestlist handles **personal finances, private diary entries, menstrual cycle data, smartwatch sleep biometrics, and personal photos**.

---

## 1. Authentication & Sessions

- **Provider:** Supabase Auth (Email/Password, Google & Apple OAuth, Passkeys Phase 6).
- **Rules:** Short-lived access tokens (`<= 1h`) with refresh rotation; breach-safe login errors (`"Email or password is incorrect. Try again."` — never reveal email existence); 5-failure server-enforced login lockout; fresh password re-verification required before Diary PIN reset, JSON export containing Diary/Cycle SPI, or account deletion.
- **Production Local-Auth Ban (`ADR-011`):** `localStorage` auth and sensitive state caching MUST be disabled in `NODE_ENV=production`.

---

## 2. Authorization & Defense in Depth

1. **PostgreSQL Row-Level Security (RLS):** Enabled on EVERY `public.*` table (`auth.uid() = user_id`) AND the private Supabase Storage bucket (`memories`, scoped to `(storage.foldername(name))[1] = auth.uid()::text`).
2. **API JWT Verification (Hono):** Every protected `/api/*` route validates the Supabase JWT signature and derives the user id strictly from the verified token.
3. **Service-Role-Only Tables (Zero Client RLS):** `notes_security`, `notes_unlock_sessions`, `diary_entries`, `health_integrations`, `health_sync_tokens`, `calendar_feeds`, `app_secrets` and `usage_counters` are readable/writable **exclusively** by the API server. There is no `audit_log` or `ai_usage_log` table yet.
4. **Diary Unlock Gate (`ADR-006`, `R-23`):** Diary entries (strictly separate from unlocked Checklist/Planner and unlocked Bookshelf) require a server-verified scrypt 4-digit PIN, 5-attempt escalating lockout (`60s` → `300s` → `900s`), and 10-minute sliding HttpOnly unlock token.

---

## 3. RA 10173 Sensitive Personal Information (SPI) — Cycle & Biometrics (`ADR-020`)

Under the Philippine Data Privacy Act of 2012 (RA 10173), health/menstrual cycle records and smartwatch biometric data qualify as **Sensitive Personal Information (SPI)**:
- **Explicit Opt-In Consent:** Menstrual cycle tracking (`cycle_settings.tracking_enabled`) and Huawei Health integration MUST default to OFF and record explicit `consent_accepted_at` before storing data.
- **Data Minimization:** Huawei Health Kit scopes are limited to five read-only activity scopes (steps, distance, calories, daily activity summary, activity records). Sleep, heart rate, stress and reproductive data are never requested from Huawei (ADR-068).
- **Encryption at Rest:**
  - `diary_entries.body_ciphertext` (plus diary `title`, `location`, `ai_summary`, `ai_themes`) and optional `cycle_logs.notes_ciphertext`: **AES-256-GCM** encrypted with server-managed `DIARY_ENCRYPTION_KEY` (per-row random 12-byte IV).
  - `health_integrations` Huawei OAuth access/refresh tokens: **AES-256-GCM** encrypted with `HEALTH_TOKEN_ENCRYPTION_KEY` in a service-role-only table.
  - **Huawei Sleep Screenshots (`Tier 1`):** Processed strictly in server memory via Gemini Vision and **discarded immediately** after extracting structured numbers — never saved to disk or Storage.
- **One-Way Diary Isolation (`ADR-021`):** Moods logged in `Energy & Cycle` may pre-fill a suggestion in `Diary`, while PIN-locked `Diary` moods and text NEVER leak into unlocked views or APIs.
- **Mandatory Non-Medical Disclaimer:** Energy & Cycle, Sleep, and AI Day Coach screens MUST clearly state: *"For personal pattern awareness and calm scheduling only — not medical advice, diagnosis, or contraception."*

---

## 4. Secrets & Environment Boundary

- **NEVER** commit real secrets, hardcode keys, or prefix private keys with `VITE_`.
- **Public (`VITE_*`):** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SPOTIFY_CLIENT_ID`, `VITE_ENABLED_OAUTH_PROVIDERS`, `VITE_ENABLE_DEMO_MODE`, `VITE_SIGNUPS_OPEN` ONLY.
- **Private (Server-Only):** `SUPABASE_SERVICE_ROLE_KEY`, `DIARY_ENCRYPTION_KEY`, `HEALTH_TOKEN_ENCRYPTION_KEY`, `INTERVALS_API_KEY` (serves only the account in `INTERVALS_USER_EMAIL`, ADR-069), `GROQ_API_KEY`, `GEMINI_API_KEY`, `FALLBACK_LLM_API_KEY`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `HUAWEI_CLIENT_SECRET`, `LASTFM_API_KEY`, `HARDCOVER_API_TOKEN`. The cron token and push (VAPID) keys are stored in `app_secrets`.

---

## 5. API, Web & File Upload Security

- **Validation & Headers:** Zod validation on 100% of inputs; native Hono security headers with strict CSP (allowing Google Fonts, Supabase URL, Deezer preview `media-src`, and `open.spotify.com` `frame-src` only); explicit `ALLOWED_ORIGINS` CORS allowlist; HSTS; `X-Frame-Options: DENY`.
- **Book search (`ADR-065`):** signed-in users only; the server sends Open Library, and Hardcover when its token is set, the typed words or a book's work key and nothing about the account. It saves only a cover number, a work key in one fixed shape, a Hardcover number, and a cover address that must be on Hardcover's own picture hosts.
- **Accounts (`ADR-067`):** new accounts are closed in Supabase; passwords need 12 characters; logging out clears private copies from the browser; Spotify sign-in is tied to the browser that started it; push endpoints must belong to a browser notification service.
- **Rate Limits:** General API `120 req/min`; AI endpoints `20 req/min` per IP + daily per-account cap (`100` AI helps, counted by signed-in user id; ADR-059); Diary PIN routes `30 per 15 min` + 5-attempt DB lockout (`60s/300s/900s`). Values live in `apps/api/src/hono/rateLimit.ts`.
- **File Uploads & Media Protection:**
  - **Bookshelf & Vision Board Photos (`R-47`):** Allowed formats `image/webp` (compressed client-side from JPEG/PNG/HEIC), max `500 KB` stored (`<= 3 MB` raw pre-compression), max **5 photos/day** on Bookshelf. **EXIF GPS/camera metadata MUST be stripped** prior to upload. Served via private Supabase Storage signed URLs (`1h` expiry) — never public URLs.
  - **Huawei Sleep Screenshots:** Allowed MIME `image/jpeg`, `image/png`, `image/webp`, magic-byte verified, max `3 MB`, processed in RAM only.
  - **CSV & `.ics` Calendar Imports:** CSV (`text/csv`, max `2 MB`, `<= 2,000` rows, formula-injection sanitized); `.ics` (`text/calendar`, max `1 MB`, parsed strictly for `VEVENT` summary/start/end/rrule without executing external URLs).

---

## 6. Approved Truthful Privacy Copy (`C2`) & Prohibited Data

- **PROHIBITED DATA (Never Collect or Store):** Bank logins, MPINs, OTPs (stripped before SMS paste parse), full card/account numbers (`last4` max 4 digits only), raw pasted SMS text, raw uploaded Huawei screenshots.
- **FORBIDDEN CLAIMS:** Never claim `"zero-knowledge"`, `"256-bit client-side vault"`, `"local-first"`, `"Open Finance"`, `"scans OTP"`, medical accuracy, or fake social proof.
- **APPROVED COPY:**
  - `"Your data is encrypted in transit and at rest."`
  - `"Diary entries are locked behind your PIN and encrypted at rest. Text is sent to our AI service only when you ask for mood reading or song suggestions."`
  - `"Your sleep, energy, and cycle logs are used only to suggest calmer daily schedules and personal patterns — never medical advice."`
  - `"We never ask for your bank login, OTP, or full card number."`
  - `"You add your accounts yourself, and Chestlist adds up your totals."`
  - `"You can export or delete your data anytime."`

---

## 7. Logging Rules

- **NEVER LOG:** Passwords, PINs, hashes, JWTs, cookies, API/encryption keys, Huawei OAuth tokens, diary text, menstrual cycle dates/notes, sleep/HR biometrics tied to user identity, pasted SMS text, or Bookshelf photo captions/signed URLs.
- **ALWAYS LOG (Structured & Redacted):** Auth events, PIN unlocks/lockouts/resets, export/reset/delete events, Huawei connect/disconnect/sync status (counts/status only), `5xx` errors, rate-limit blocks, and content-free AI usage (`feature`, `model`, `tokens`, `latencyMs`, `status`).

---

## 8. Current v3 Security Audit & Ship-Gate Checklist

| Priority | Known Baseline Gap in Live `chestlist-v3` | Remediation (`ROADMAP.md` Phase A) |
|---|---|---|
| **P0** | Client-side 32-bit FNV-1a `hashPin` (`src/api.ts:860`) + client-readable `notes_pin_hash` on `profiles` & signup metadata | Move to server-only `notes_security` (Argon2id/scrypt) + `/api/v1/notes/*` (`ADR-006`) |
| **P0** | Plaintext `diary_entries.content` in DB & `localStorage` fallback | AES-256-GCM encryption + ban `localStorage` sensitive cache in prod (`ADR-006`, `ADR-011`) |

> **2026-12-18 check:** the browser fallback copy (`chestlist_fb_<userId>`) was still saving decrypted diary entries for real accounts, and 4 rows from before encryption still held plain text. Fixed: `apps/web/src/lib/fallbackPrivacy.ts` keeps diary entries out of browser storage for real accounts and removes any already saved; locking clears them from memory; the server encrypts leftover plain-text rows once at startup (`SupabaseNotesStore.encryptLegacyDiaryRows`), and diary title, place, AI summary and AI themes are now encrypted too.
| **P0** | Unauthenticated, un-rate-limited `/api/categorize-expense` & `/api/analyze-note` (`server.ts`) | Add `authJwt`, `helmet`, `cors`, Zod, `express-rate-limit`, DB daily cap |
| **P1** | Prohibited `accounts.account_number` column & missing RLS migrations for `categories`/`subcategories`/`learned_category_rules` | Migration `0002`: drop `account_number`, add missing tables + strict RLS (`ADR-007`) |

**Release Gate:**
- [ ] All P0/P1 remediations complete and verified by automated tests.
- [ ] `100%` of `public.*` tables & private Storage buckets pass cross-user RLS isolation tests.
- [ ] Menstrual Cycle & Huawei Health opt-in consent, encryption, non-medical disclaimers, and RA 10173 Privacy Policy verified.
- [ ] Bookshelf EXIF stripping, 5-photo/day cap, and signed URL expiry verified.
- [ ] Zero high/critical CVEs (`npm audit --omit=dev`) and zero leaked secrets.
