# LIFE OS

A calm personal operating system for planning, focus, routines, reflection, and everyday life — live at [mylifeosplanner.com](https://mylifeosplanner.com) and open source on [GitHub](https://github.com/ametallurgisto/mylifeos-app).

## Capabilities

- **Interface & feedback:** Liquid Glass themes (Obsidian Glass, Midnight Aurora, Warm Frost), motion primitives, procedural Web Audio SFX, reduced-motion/transparency support, and keyboard-visible focus states.
- **Navigation & triage:** 5-anchor navigation shell with 1-click inline Attention Triage, quick capture with smart natural-language parsing, energy adaptation, Start Fresh / Shut Down Day rituals, and living signals.
- **All 8 hubs:** Plan (Today, Inbox, GTD, Prioritize, Time Blocking, Week, Weekly Review, Focus Sessions), Outcomes (goals, projects, milestones), Routines (minimum versions, flexible targets, intentional rest, optional reminder times), Learning, Reflection (private Daily Journal with guided and free writing), Money (manual guardrails, transactions, recurring commitments), Health (manual signals and movement logs), and Lifestyle (shopping, recipes, watchlist).
- **Backend & security:** Next.js App Router with TypeScript strict mode, Supabase SSR + Bearer JWT auth (Google, Sign in with Apple ready, email magic links), PostgreSQL schema with account-scoped RLS and composite foreign keys, embedded PGlite database verification, health endpoint, runtime smoke checks, and CI.
- **AI & Capture integrations:** Scoped Capture API (`POST /api/capture`), stateless Streamable HTTP MCP server (`POST /api/mcp`), and REST endpoints (`/api/ai/{today,schedule,gtd,reflection}`) with per-token scopes, SHA-256 hash-only storage, quotas, idempotency, and activity logging.
- **Privacy & mobile foundation:** Public Privacy, Terms, and Support pages, JSON account export, guarded self-service account deletion (with email release for clean re-registration and Apple TN3194 token revocation support), dynamic Apple App Site Association (`/.well-known/apple-app-site-association`), idempotent mobile capture RPC, compact Today snapshot RPC, and deterministic shared domain test fixtures.

The public preview uses an explicit demo adapter, while `/app` switches to the Supabase repository once configured. Implementation notes live in [`docs/`](docs/), including [`docs/STEP_19_GTD_WORKFLOW.md`](docs/STEP_19_GTD_WORKFLOW.md), [`docs/PRODUCTION_READINESS_AUDIT.md`](docs/PRODUCTION_READINESS_AUDIT.md), and [`docs/PRODUCTION_RUNBOOK.md`](docs/PRODUCTION_RUNBOOK.md).

## Local development

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

Fill in the Supabase values in `.env.local` for cloud auth and persistence, then open `http://localhost:3000`.

## Quality checks

```bash
pnpm test
pnpm lint
pnpm run db:verify
pnpm build
pnpm check
```

## License

Licensed under the [Apache License, Version 2.0](LICENSE). Copyright 2026-2027 Ahmed Khalaf.
