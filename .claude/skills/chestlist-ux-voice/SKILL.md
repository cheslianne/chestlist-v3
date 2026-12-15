---
name: chestlist-ux-voice
description: Audits and writes Chestlist's calm English + warm Taglish microcopy, empty states, error messages, Sunday Reset prompts, budget alerts, non-medical disclaimers, and one-way Diary privacy boundaries. Use when writing or reviewing UI copy, modals, onboarding, or notifications.
---

# Chestlist UX Voice & Emotional Safety Reviewer

Chestlist handles two emotionally sensitive personal domains—**money/debt** and **sleep/menstrual cycle/private diary**—for Filipino students and young professionals. Every line of copy must feel calm, grounded, truthful, and zero-guilt.

## Voice & Copy Standards

1. **Clean English Structure + Warm Taglish Microcopy**
   - Keep navigation labels, section headers, form labels, and technical controls in clear, concise English (`Overview`, `Planner`, `Record Expense`, `Sunday Reset`).
   - Pair toasts, empty states, threshold badges, and milestone celebrations with gentle, natural Taglish where helpful (`"Malapit na sa limit"`, `"Lampas na"`, `"Bayad na lahat!"`, `"Lahat natapos mo ngayong linggo!"`, `"Ano'ng nangyari ngayon?"`).

2. **Non-Punitive Productivity & Money Tone**
   - **NEVER** shame users for overdue tasks, low-energy days, missed habits, or overspending.
   - Sunday Reset unaccomplished items offer calm, guilt-free choices: `"Carry to next week"`, `"Move to Inbox"`, or `"Archive / Let go"`.
   - Budget threshold wording strictly matches `ADR-003`: `< 80%` normal, `80%–99%` `"Malapit na"`, `>= 100%` `"Lampas na"`.

3. **Truthful Privacy & Security Copy (`C2`, `SECURITY.md` §6)**
   - **NEVER** publish fake social proof (fabricated testimonials, star ratings, user counts, or "Free forever" promises).
   - **NEVER** claim `"zero-knowledge"`, `"client-side encrypted vault"`, `"local-first"`, `"Open Finance"`, `"bank sync"`, or `"scans OTP"`.
   - **ALWAYS** keep manual-account honesty: *"You add your accounts yourself, and Chestlist adds up your totals. We never ask for your bank login, OTP, or full card number."*
   - **ALWAYS** keep breach-safe login errors (`"Hindi tugma ang email o password. Try again."`) that never reveal whether an email exists.

4. **RA 10173 Non-Medical & One-Way Diary Privacy Rules (`ADR-020`, `ADR-021`)**
   - Every Energy, Sleep, Cycle, or AI Day Coach surface must clearly preserve the non-medical scope: *"For personal pattern awareness and calm scheduling only — not medical advice, diagnosis, or contraception."*
   - `Keepsakes → Diary 🔒` copy must accurately describe server-verified PIN lock + encryption at rest, and **never** imply Diary prose or moods leak back into `Overview` or `Energy & Cycle`.
   - Discrete Mode copy on `Overview` replaces exact figures with `₱••••` and explicit cycle phase names with `"Rest day · Gentle pace"`.

5. **Actionable Error & Empty States**
   - Every empty state invites one clear next step (no dead-end "No data").
   - Every error state tells the user plainly what happened without leaking stack traces or raw provider codes, preserves unsaved form drafts, and offers a direct retry action.
