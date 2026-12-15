# CLAUDE.md — Chestlist (`chestlist-v3`)

Auto-loaded instructions for Claude Code and AI coding agents working in `chestlist-v3`.

## Canonical Sources of Truth

Read the relevant docs before making non-trivial changes; never silently contradict accepted ADRs:
- **Operating Rules & Ground Rules:** `docs/AGENTS.md`
- **Design System Contract:** `DESIGN.md` and `docs/DESIGN_SYSTEM.md`
- **Product, UX & Decisions:** `docs/PRD.md`, `docs/UX_FLOWS.md`, `docs/DECISIONS.md`, `docs/ROADMAP.md`
- **Engineering, Schema & Security:** `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/DATABASE.md`, `docs/SECURITY.md`, `docs/DEPLOYMENT.md`

## Project-Specific Skills

Use these local skills under `.claude/skills/` when relevant:
- `chestlist-stitch-guard` — enforces 5 Stitch Light + 5 Warm Dark `--c-*` tokens, Bold Poppins, `src/components/ui/`, Discrete Mode, and Anti-AI-Slop rules.
- `chestlist-ux-voice` — enforces calm English + warm Taglish microcopy, non-punitive Sunday Reset & budget copy, RA 10173 disclaimers, and truthful privacy copy.
- `accessibility-auditor`, `web-design-guidelines`, `tailwind-patterns`, `react-best-practices`, `supabase-postgres-best-practices`, `vulnerability-scanner`, `systematic-debugging`, `code-reviewer`.

## Non-Negotiable Architecture & Deployment Guardrails

1. **Protect Live Render Deployment:** Keep root `npm ci && npm run build` and `npm start` (`node dist-server/server.mjs`) working on a single same-origin service (required for `HttpOnly` Diary unlock cookies). Keep `GET /api/health` and `GET /api/health/ready` healthy.
2. **Integer Centavos Only (`R-1`–`R-5`):** Never store or sum floating-point PHP currency. Keep all domain calculators 100% pure inside `src/domain/` (zero React, DOM, Supabase, or server imports).
3. **Strict Backend & Security Boundaries (`ADR-006`, `ADR-020`, `ADR-021`):** Never expose server secrets (`GEMINI_API_KEY`, `DIARY_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `HEALTH_TOKEN_ENCRYPTION_KEY`, `HUAWEI_CLIENT_SECRET`) to `src/`. Enable PostgreSQL RLS in the same migration as every new table.
4. **Locked 5-UI Stitch Architecture (`ADR-025`):** Strictly 5 top-level spaces (`Overview`, `Planner`, `Energy & Cycle`, `Finances`, `Keepsakes`) + Discrete Mode toggle. No Global Quick Capture (`Cmd+K`), no Mobile "More" drawer, no hardcoded hexes or raw Tailwind grays (`bg-white`, `text-slate-*`) in components.
5. **Do Not Expand `src/api.ts`:** Put pure calculators in `src/domain/`, client services in `src/services/`, and server endpoints in `server/`.

## Required Verification Before Finishing

```bash
npm run typecheck
npm run typecheck:strict
npm run lint
npm run test
npm run test:integration
npm run build
```

Update affected files under `docs/` and `docs/CHANGELOG.md` in the same PR (see `docs/AGENTS.md` §6).
