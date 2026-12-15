# Environment Configuration

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Last Updated:** 2026-12-08

Every environment variable MUST be documented here and mirrored (with safe placeholders only) in `.env.example`.

---

## 1. Public Variables (Client Bundle — `VITE_*` Prefix Only)

> **Rule:** Never prefix private API keys, encryption keys, OAuth secrets, or service-role keys with `VITE_`.

| Variable | Required | Default | Description |
|---|---|---|---|
| `VITE_SUPABASE_URL` | Staging/Prod | — | Supabase project URL (`https://<ref>.supabase.co`) |
| `VITE_SUPABASE_ANON_KEY` | Staging/Prod | — | Supabase publishable anon key (strict RLS enforced on all tables & buckets) |
| `VITE_APP_URL` | Optional | `window.location.origin` | Canonical frontend URL for OAuth & password-reset redirects |
| `VITE_ENABLE_DEMO_MODE` | Dev ONLY | `false` | Enables `localStorage` demo fallback when `NODE_ENV !== 'production'` (`ADR-011`) |
| `VITE_SPOTIFY_CLIENT_ID` | Optional | — | Public Spotify Developer App Client ID for PKCE OAuth & full-song Web Playback SDK (`http://127.0.0.1:3000/spotify-callback` locally) |

---

## 2. Private Variables (Server-Side Only — Express Runtime)

### Core Runtime & Supabase Admin
| Variable | Required | Default | Description |
|---|---|---|---|
| `NODE_ENV` | Required | `development` | `development`, `test`, or `production` |
| `PORT` | Optional | `3000` | Express bind port (`0.0.0.0`) |
| `APP_URL` | Prod | `http://localhost:3000` | Public server origin |
| `ALLOWED_ORIGINS` | Prod | `http://localhost:3000` | Comma-separated CORS allowlist |
| `DEFAULT_TIMEZONE` | Optional | `Asia/Manila` | Default timezone for Sunday Reset & Monday rollover |
| `SUPABASE_URL` | Staging/Prod | — | Server-side Supabase URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Staging/Prod | — | Admin key strictly for `notes_security`, `notes_unlock_sessions`, `health_integrations`, `audit_log`, `ai_usage_log`, and cron jobs |
| `SUPABASE_JWT_SECRET` | Staging/Prod | — | Verifies Supabase user access tokens in `authJwt` middleware |
| `SUPABASE_STORAGE_BUCKET_EXPORTS` | Optional | `exports` | Private bucket for 15-min signed JSON/CSV exports & Calm Reset snapshots |
| `SUPABASE_STORAGE_BUCKET_MEMORIES` | Optional (Phase E) | `memories` | Private bucket for WebP Bookshelf photos & thumbnails |
| `SUPABASE_STORAGE_BUCKET_VISION` | Optional (Phase C) | `vision` | Private bucket for Vision Board & habit images |

### AI Services (Google Gemini)
| Variable | Required | Default | Description |
|---|---|---|---|
| `GEMINI_API_KEY` | Required for AI | — | Server-side `@google/genai` key |
| `GEMINI_MODEL` | Optional | `gemini-3.6-flash` | Main model for expense categorization, mood reading and song picks (`gemini-3.5-flash-lite` is used as the second model) |
| `GROQ_API_KEY` | Recommended | — | Main AI for diary mood reading and song picks. Turn on Zero Data Retention in the Groq console; this is the only AI provider besides Gemini allowed to read diary text |
| `GROQ_MODELS` | Optional | `openai/gpt-oss-120b,llama-3.3-70b-versatile` | Comma-separated Groq model IDs, tried in order |
| `GROQ_VISION_MODEL` | Optional | `qwen/qwen3.8-27b` | Groq model that reads Huawei sleep screenshots |
| `FALLBACK_LLM_BASE_URL` | Optional | — | Backup AI provider used when Groq and Gemini are missing, out of quota or failing. Any OpenAI-compatible API, e.g. `https://openrouter.ai/api/v1` or `https://api.groq.com/openai/v1` |
| `FALLBACK_LLM_API_KEY` | Optional | — | API key for the backup provider |
| `FALLBACK_LLM_MODELS` | Optional | — | Comma-separated model IDs, tried in order. Raw diary text is never sent to this provider, only mood, themes and the short summary |
| `LASTFM_API_KEY` | Optional | — | Free Last.fm key. Adds real listening data (mood/language tags, tracks similar to songs you loved) as song candidates |
| `GEMINI_FALLBACK_MODEL` | Optional | `gemini-4-hydrogen` | Hedged fallback model |
| `GEMINI_INSIGHTS_MODEL` | Optional | `gemini-2.5-flash` | Vision & deep reasoning model (Huawei sleep screenshot Vision extraction + 14–60 day pattern insights) |
| `AI_DAILY_CALL_CAP` | Optional | `50` | Max AI calls per user per `Asia/Manila` calendar day |

### Encryption, Diary Sessions & Cron Jobs
| Variable | Required | Default | Description |
|---|---|---|---|
| `DIARY_ENCRYPTION_KEY` | Staging/Prod | — | 32-byte base64 AES-256-GCM key encrypting `diary_entries.body_ciphertext` & sensitive `cycle_logs.notes_ciphertext` (`openssl rand -base64 32`) |
| `NOTES_SESSION_SECRET` | Staging/Prod | — | 32-byte hex secret signing 10-min Diary unlock session tokens |
| `JOBS_SECRET` | Staging/Prod | — | 32-byte hex secret authenticating `X-Jobs-Secret` cron triggers |

### Huawei Health, Music, Email & Monitoring (Phases C–F)
| Variable | Required | Default | Description |
|---|---|---|---|
| `HEALTH_TOKEN_ENCRYPTION_KEY` | Phase F | — | Separate 32-byte base64 AES-256-GCM key encrypting Huawei OAuth tokens in `health_integrations` |
| `HUAWEI_CLIENT_ID` | Phase F | — | Huawei AppGallery Connect OAuth client ID |
| `HUAWEI_CLIENT_SECRET` | Phase F | — | Huawei AppGallery Connect OAuth client secret |
| `HUAWEI_REDIRECT_URI` | Phase F | — | `<APP_URL>/api/v1/integrations/huawei/callback` |
| `DEEZER_API_BASE` | Optional | `https://api.deezer.com` | Primary music catalog & 30s preview endpoint |
| `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` | Optional | — | Second-source music verifier credentials |
| `EMAIL_PROVIDER_API_KEY` / `EMAIL_FROM` | Optional | — | Transactional email (debt reminders, opt-in weekly summary) |
| `SENTRY_DSN` | Optional | — | PII-scrubbed error tracking |
| `DISABLE_HMR` | Dev/Headless | `false` | Disables Vite HMR/watcher in headless agent runs |

---

## 3. Startup & Secret Handling Rules

- **Fail-Fast Production Boot:** `server/config.ts` validates all required production vars with Zod at startup and exits non-zero if any critical secret is absent.
- **Per-Environment Isolation:** Local, Staging, and Production MUST use separate Supabase projects, encryption keys, Gemini keys, and Huawei OAuth clients.
- **Never commit `.env` files.** Keep `.env.example` synchronized whenever variables change.
