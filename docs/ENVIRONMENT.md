# Environment Configuration

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Last Updated:** 2026-12-22

Every environment variable MUST be documented here and mirrored (with safe placeholders only) in `.env.example`.

---

## 1. Public Variables (Client Bundle — `VITE_*` Prefix Only)

> **Rule:** Never prefix private API keys, encryption keys, OAuth secrets, or service-role keys with `VITE_`.

| Variable | Required | Default | Description |
|---|---|---|---|
| `VITE_SUPABASE_URL` | Staging/Prod | — | Supabase project URL (`https://<ref>.supabase.co`) |
| `VITE_SUPABASE_ANON_KEY` | Staging/Prod | — | Supabase publishable anon key (strict RLS enforced on all tables & buckets) |
| `VITE_ENABLE_DEMO_MODE` | Dev ONLY | `false` | Enables `localStorage` demo fallback when `NODE_ENV !== 'production'` (`ADR-011`) |
| `VITE_SIGNUPS_OPEN` | Optional | `false` | Shows the sign-up buttons. Supabase must also allow new users (`ADR-067`) |
| `VITE_SPOTIFY_CLIENT_ID` | Optional | — | Public Spotify Developer App Client ID for PKCE OAuth & full-song Web Playback SDK (`http://127.0.0.1:3000/spotify-callback` locally) |
| `VITE_ENABLED_OAUTH_PROVIDERS` | Optional | — | Social sign-in buttons to show, comma-separated (`google`). Each must also be enabled in Supabase |

---

## 2. Private Variables (Server-Side Only — API Runtime)

### Core Runtime & Supabase Admin
| Variable | Required | Default | Description |
|---|---|---|---|
| `NODE_ENV` | Required | `development` | `development`, `test`, or `production` |
| `PORT` | Optional | `3000` | Server port (`0.0.0.0`) |
| `APP_URL` | Prod | `http://localhost:3000` | Public server origin |
| `ALLOWED_ORIGINS` | Prod | `http://localhost:3000` | Comma-separated CORS allowlist |
| `SUPABASE_URL` | Staging/Prod | — | Server-side Supabase URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Staging/Prod | — | Admin key strictly for `notes_security`, `notes_unlock_sessions`, `health_integrations`, `app_secrets` and other server-only tables |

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
| `INTERVALS_API_KEY` | Optional | — | Personal Intervals.icu key: Huawei sleep, resting heart rate, steps and workouts (`ADR-069`). Works only with `INTERVALS_USER_EMAIL` |
| `INTERVALS_USER_EMAIL` | Optional | — | Email of the one Chestlist account that may read that data |
| `HARDCOVER_API_TOKEN` | Optional | — | Hardcover key for the Library search (many Filipino books, `ADR-066`). Give it only `read:catalog`; replace it when it expires |
| `AI_DAILY_CALL_CAP` | Optional | `50` | Max AI calls per user per `Asia/Manila` calendar day |

### Encryption

> Diary unlock sessions are random tokens stored hashed in `notes_unlock_sessions`; the cron token and push keys live in `app_secrets`. None of them needs a variable. **Keep a copy of `DIARY_ENCRYPTION_KEY` outside Render: without it, diary entries can't be read.**

| Variable | Required | Default | Description |
|---|---|---|---|
| `DIARY_ENCRYPTION_KEY` | Staging/Prod | — | 32-byte base64 AES-256-GCM key encrypting `diary_entries.body_ciphertext` & sensitive `cycle_logs.notes_ciphertext` (`openssl rand -base64 32`) |

### Google Calendar, Huawei Health & Tooling
| Variable | Required | Default | Description |
|---|---|---|---|
| `GOOGLE_CALENDAR_CLIENT_ID` | For Google Calendar | — | OAuth client ID (`ADR-029`) |
| `GOOGLE_CALENDAR_CLIENT_SECRET` | For Google Calendar | — | OAuth client secret |
| `GOOGLE_CALENDAR_REDIRECT_URI` | Optional | `APP_URL` + callback path | OAuth callback |
| `TRUST_PROXY` | Optional | On when `RENDER=true` | Trust Render's proxy for client IPs |
| `HEALTH_TOKEN_ENCRYPTION_KEY` | With Huawei | — | Separate 32-byte base64 AES-256-GCM key encrypting Huawei OAuth tokens in `health_integrations` |
| `HUAWEI_CLIENT_ID` | Phase F | — | Huawei AppGallery Connect OAuth client ID |
| `HUAWEI_CLIENT_SECRET` | Phase F | — | Huawei AppGallery Connect OAuth client secret |
| `HUAWEI_REDIRECT_URI` | Phase F | — | `<APP_URL>/api/v1/integrations/huawei/callback` |
| `DISABLE_HMR` | Dev/Headless | `false` | Disables Vite HMR/watcher in headless agent runs |

---

## 3. Startup & Secret Handling Rules

- **Fail-Fast Production Boot:** `apps/api/src/config.ts` validates all required production vars with Zod at startup and exits non-zero if any critical secret is absent.
- **Per-Environment Isolation:** Local, Staging, and Production MUST use separate Supabase projects, encryption keys, Gemini keys, and Huawei OAuth clients.
- **Never commit `.env` files.** Keep `.env.example` synchronized whenever variables change.
