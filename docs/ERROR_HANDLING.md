# Error Handling

**Product:** Chestlist (`chestlist-v3` — Life & Finance Operating System)
**Last Updated:** 2026-12-08

Chestlist handles every failure calmly and safely — never exposing stack traces, SQL errors, or tokens, never losing user input, and never letting an optional AI/sync outage block core manual workflows.

---

## 1. Standard Error Envelope (`/api/v1/*`)

```json
{
  "data": null,
  "error": {
    "code": "MACHINE_READABLE_CODE",
    "message": "Clear, safe, non-technical explanation for the user.",
    "details": {}
  }
}
```

---

## 2. HTTP Status Contract

| Status | Codes | Expected Client Behavior |
|---|---|---|
| `400` | `BAD_REQUEST`, `VALIDATION_ERROR` | Highlight invalid inputs inline using `details.fields`. |
| `401` | `UNAUTHORIZED`, `TOKEN_EXPIRED` | Attempt silent Supabase token refresh once; else clear sensitive state and route to Login. |
| `403` | `FORBIDDEN`, `CONSENT_REQUIRED`, `INVALID_KEY` | Block unauthorized action or prompt opt-in consent (e.g., Cycle SPI). |
| `404` | `NOT_FOUND` | Indistinguishable from cross-tenant denial. |
| `409` | `DUPLICATE_EXTERNAL_REF`, `CONFLICT`, `RESET_ALREADY_COMPLETED` | Surface calm conflict notice without crashing. |
| `422` | `OVERPAYMENT_NOT_ALLOWED`, `NO_TRANSACTION_FOUND`, `DEADLINE_REQUIRED`, `UNREADABLE_SCREENSHOT`, `DAILY_PHOTO_LIMIT_REACHED`, `FILE_TOO_LARGE` | Display exact actionable inline message (e.g., `"Maximum 5 photos per day reached."`). |
| `423` | `NOTES_LOCKED`, `NOTES_PIN_LOCKED` | Immediately wipe decrypted Diary state from memory and present `NotesPinGate` (with lockout countdown if locked). |
| `429` | `RATE_LIMITED`, `QUOTA_EXCEEDED`, `AI_DAILY_CAP_REACHED` | Show gentle notice; allow manual flows (manual category, manual sleep/plan, local mood estimate) to continue uninterrupted. |
| `500` / `502` / `503` / `504` | `INTERNAL_ERROR`, `UPSTREAM_ERROR`, `SERVICE_UNAVAILABLE`, `TIMEOUT`, `HUAWEI_SYNC_FAILED` | Log correlated `requestId` server-side; preserve user form input; render calm Retry banner. |

---

## 3. Subsystem Degradation Rules

- **Gemini AI (Categorize / Diary Mood / Energy Day Coach / Pattern Analysis / Vision Screenshot):**
  - Hedged fallback (`1900ms` categorize; `3500ms` diary/coach). Fail-fast on `429` or `403`. Abort in-flight calls on client disconnect.
  - Unreadable Huawei Sleep Screenshot → `422 UNREADABLE_SCREENSHOT` and gently opens manual bedtime/wake-up inputs without losing energy/mood selections.
  - AI Day Coach failure → still shows the **deterministic capacity recommendation** (computed locally from sleep + energy + cycle) so the user can manually drag/pick Top 3 Priorities.
- **Huawei Health Kit Cloud OAuth (Phase F):**
  - Expired/revoked refresh token → mark `health_integrations.status = 'reconnect_required'`; show subtle `"Reconnect Huawei Health"` chip in Energy & Cycle; manual & screenshot input remain 100% available.
  - Huawei Cloud rate limit / maintenance → skip silently in background cron and retry next window without spamming error alerts.
- **Bookshelf & Vision Photo Uploads (Phase E):**
  - Compress client-side before upload; if a single photo fails out of a batch of 5, preserve already-uploaded photos and display a per-photo `"Retry"` button.
  - Reject `> 5` photos/day (`422`) or non-image/corrupt files cleanly before hitting Storage.
- **Database & Atomic Writes:**
  - Multi-table writes (Sunday Reset + task moves, savings deposit + transfer, debt payment + transaction) run atomically; failures roll back completely and keep user form state intact.
- **Auth & Diary PIN:**
  - Never auto-retry failed logins or PIN checks (protects against accidental lockout).

---

## 4. Retry Policy

| Operation | Auto-Retry | Manual Retry |
|---|---|---|
| Idempotent `GET` reads | Max `1` retry on transient network/`503` after `500ms` | Explicit `"Retry"` button |
| `POST /api/categorize-expense` | Max `1` retry on `429` after `2000ms` | Re-trigger or pick manually |
| Money / Sunday Reset mutations | Only on network timeout/`503` with identical `Idempotency-Key` | Reuses same `Idempotency-Key` |
| Auth / Diary PIN / Huawei OAuth | **Never** auto-retry | Manual user action |

---

## 5. Approved User-Facing Microcopy Bank

| Situation | Approved Copy |
|---|---|
| Generic error | `"May nangyaring mali. Subukan ulit."` (paired with `"Retry"`) |
| Wrong login | `"Hindi tugma ang email o password. Try again."` |
| Wrong Diary PIN | `"Hindi tugma. Try again."` |
| Low energy / Period day (Normal vs. Discrete) | `"Resting is enough today. Keep your list light."` / Discrete Overview: `"Rest day · Gentle pace"` |
| Sunday Reset prompt | `"Sunday Reset — review what got done, carry over what still matters, and start fresh."` |
| Unaccomplished carry-over | `"Hindi pa natapos — move to next week, send to Inbox, or let it go."` |
| Unreadable Huawei screenshot | `"Couldn't read the sleep hours clearly. You can type them in below."` |
| Huawei reconnect needed | `"Huawei Health sync paused. Reconnect anytime in Energy & Cycle settings."` |
| Bookshelf 5-photo limit | `"You've tucked 5 memories for this day — remove one to add another."` |
| Expense / Deposit / Payment | `"Naidagdag na ang gastos mo."` / `"Okay, nakapaghulog ka na!"` / `"Successfully inputted!"` |
| Debt / Goal / Checklist done | `"Bayad na lahat! Successfully paid."` / `"Naabot mo na ang [Goal] goal mo!"` / `"Congratulations, you completed your tasks!"` |
| Category 80% / 100% (`R-10`) | `"Malapit na sa limit ang [Category]."` / `"Lampas na sa budget ang [Category]."` |
| Empty states | `"Wala pang gastos ngayong linggo."` · `"Wala kang utang. Ang galing!"` · `"Plant your first habit today."` · `"Tap any day to tuck a memory into this month's book."` |
