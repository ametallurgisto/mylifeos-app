# LIFE OS production application

This is the production codebase that follows the validated spreadsheet and high-fidelity web prototype. It is intentionally separate from `master-planner-web-prototype` so the approved reference remains unchanged.

## Production status

- Next.js App Router with TypeScript strict mode
- Responsive production shell with functional Today and Inbox views
- Typed planner domain and repository boundary
- Accessible quick capture, priority completion, low-energy mode, and restart flow
- Installable-web-app metadata foundation
- Reduced-motion support and keyboard-visible focus states
- Executable PostgreSQL/Supabase schema for all eight hubs
- Account-scoped row-level security and cross-account relationship protection
- Auth-user bootstrap for profile, preferences, and eight default hubs
- Embedded PostgreSQL migration and isolation verification
- Cookie-based Supabase SSR authentication foundation
- Google OAuth and email magic-link flows
- Protected cloud application route and account-scoped repository
- Three-step onboarding for name, timezone, realistic capacity, week start, and attention support
- Transactional Inbox-to-Today processing with task estimates, energy, and next actions
- Guided GTD processing with Next Actions, Waiting For, Someday/Maybe, Projects, Reference, contexts, and calm follow-up cues
- Capacity-aware Week planning with an unscheduled backlog and accessible task rescheduling
- Four-step, non-punitive Weekly Review with atomic task decisions and next-week outcomes
- Functional Outcomes hub connecting goals, projects, milestones, measurable progress, and Today actions
- ADHD-friendly Routines hub with minimum versions, flexible weekly targets, and intentional rest
- Low-pressure Learning hub with an active shelf, saved queue, progress, completion, and linked takeaways
- Private Daily Journal & Reflection with quick, guided, and free writing, autosave, searchable history, and deterministic patterns without streaks
- Calm Money hub with monthly visibility, category guardrails, transactions, and recurring commitments
- Non-clinical Health hub for personal signals, lightweight trends, movement, and recovery context
- Low-pressure Lifestyle hub combining shopping, recipes, and a watchlist without turning saved ideas into obligations
- Desktop and mobile live-flow verification against the configured Supabase project
- Production health endpoint, runtime smoke checks, recovery screens, CI workflow, and deployment runbook
- Public Privacy, Terms, and Support experiences with account-bound private support requests
- Authenticated JSON data export and guarded self-service account deletion

The public preview continues to use an explicit demo adapter. The protected `/app` route switches to the Supabase repository after project configuration. See the numbered implementation notes in `docs/`, including [`docs/STEP_19_GTD_WORKFLOW.md`](docs/STEP_19_GTD_WORKFLOW.md) for the connected GTD workspace.

Release operations are documented in [`docs/PRODUCTION_READINESS_AUDIT.md`](docs/PRODUCTION_READINESS_AUDIT.md) and [`docs/PRODUCTION_RUNBOOK.md`](docs/PRODUCTION_RUNBOOK.md).

## Local development

Use the bundled Node runtime when Node is not on the normal shell path:

```bash
PATH=/Users/ahmedkhalaf/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin:/Users/ahmedkhalaf/.cache/codex-runtimes/codex-primary-runtime/dependencies/bin/fallback:$PATH pnpm dev
```

Then open `http://localhost:3000`.

## Quality checks

```bash
pnpm lint
pnpm build
pnpm db:verify
```
