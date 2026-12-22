# CLAUDE.md — Chestlist (`chestlist-v3`)

Auto-loaded instructions for Claude Code and AI coding agents working in `chestlist-v3`.

## Monorepo Workspaces

- `packages/domain` (`@chestlist/domain`): 100% pure zero-I/O TypeScript calculators, canonical types (`types.ts`), and shared Zod API contracts (`financeContracts.ts`). Strict TypeScript (`strict: true`).
- `apps/api` (`@chestlist/api`): Node 22 backend with **Hono** (health, readiness, OpenAPI 3.1 `/api/openapi.json`, Scalar `/api/docs`, and typed `/api/v1/*` routes; Express is gone), compiling to `apps/api/dist/server.mjs`. Exports type-only `AppType` via `@chestlist/api/rpc`.
- `apps/web` (`@chestlist/web`): React 19 + Vite 8 + Tailwind v4 SPA with **TanStack Query** (`QueryClientProvider`, `src/hooks/useFinances.ts`) and end-to-end typed Hono RPC (`src/lib/rpc.ts`, `src/services/finances.ts`).

## Canonical Sources of Truth

Read the relevant docs before making non-trivial changes; never silently contradict accepted ADRs:
- **Operating Rules & Ground Rules:** `docs/AGENTS.md`
- **Design System Contract:** `DESIGN.md` and `docs/DESIGN_SYSTEM.md`
- **Product, UX & Decisions:** `docs/PRD.md`, `docs/UX_FLOWS.md`, `docs/DECISIONS.md`, `docs/ROADMAP.md`
- **Engineering, Schema & Security:** `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/DATABASE.md`, `docs/SECURITY.md`, `docs/DEPLOYMENT.md`

## Project-Specific Skills

Use these local skills under `.claude/skills/` when relevant. Where a skill still says 5 spaces, 5 themes, Poppins only or Taglish copy, guardrail 4 below wins:
- `chestlist-stitch-guard` — enforces 5 Stitch Light + 5 Warm Dark `--c-*` tokens, Bold Poppins, `apps/web/src/components/ui/`, Discrete Mode, and Anti-AI-Slop rules.
- `chestlist-ux-voice` — enforces calm English + warm Taglish microcopy, non-punitive Sunday Reset & budget copy, RA 10173 disclaimers, and truthful privacy copy.
- `tactile-stationery-ui` — physical stationery/analog surfaces (paper diary & checklist, pinned calendar, vinyl, bookshelf, Polaroid, postage stamp, bespoke SVG stats) built from `--c-*` tokens.
- `accessibility-auditor`, `web-design-guidelines`, `tailwind-patterns`, `react-best-practices`, `supabase-postgres-best-practices`, `vulnerability-scanner`, `systematic-debugging`, `code-reviewer`.

## Non-Negotiable Architecture & Deployment Guardrails

1. **Protect Live Render Deployment:** Keep root `npm ci && npm run build` and `npm start` (`node apps/api/dist/server.mjs`) working on a single same-origin service (required for `HttpOnly` Diary unlock cookies). Keep `GET /api/health` and `GET /api/health/ready` healthy.
2. **Integer Centavos Only (`R-1`–`R-5`):** Never store or sum floating-point PHP currency. Keep all domain calculators 100% pure inside `packages/domain/src/` (zero React, DOM, Supabase, or Hono imports).
3. **Strict Backend & Security Boundaries (`ADR-006`, `ADR-020`, `ADR-021`):** Never expose server secrets (`GEMINI_API_KEY`, `DIARY_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `HEALTH_TOKEN_ENCRYPTION_KEY`, `HUAWEI_CLIENT_SECRET`) to `apps/web/`. Enable PostgreSQL RLS in the same migration as every new table.
4. **Locked Navigation & Design (`ADR-025`, `ADR-049`, `ADR-063`, `ADR-064`):** 8 sidebar spaces (`Overview`, `Planner`, `Energy & Cycle`, `Finances`, `Keepsakes`, `Library`, `Learning`, `Bucket list`; the phone dock keeps the first five) + Discrete Mode toggle. 4 themes (`blush-espresso` default) in light and Warm Dark. Fraunces titles, Poppins text, English-only copy. Don't add spaces without the user asking. No Global Quick Capture (`Cmd+K`), no Mobile "More" drawer, no hardcoded hexes or raw Tailwind grays (`bg-white`, `text-slate-*`) in components.
5. **Do Not Expand `apps/web/src/api.ts`:** Put pure calculators/contracts in `packages/domain/src/`, Hono routes & stores in `apps/api/src/`, and typed RPC/TanStack Query clients in `apps/web/src/services/` & `apps/web/src/hooks/`.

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
