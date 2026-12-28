# Step 10 — Reflection hub

The Reflection hub provides a low-pressure daily check-in and turns recent entries into gentle pattern awareness.

## Product principles

- Reflection is observation, not a scorecard.
- Every field is optional; an incomplete entry is still useful.
- There are no streaks, missed-day warnings, or catch-up backlog.
- Mood and energy are signals, not performance ratings.
- Difficult days and interruptions are valid data.

## Implemented experience

- Dedicated Reflection navigation on desktop and mobile
- Optional one-to-five mood and energy check-ins
- Short prompts for what helped and what felt difficult
- Optional free-form note
- Same-day save and update flow
- Recent reflection timeline with readable signal chips
- Lightweight summaries for reflected days, average mood, average energy, and captured wins
- Explicit restart language for neurodivergent users who may miss days
- Responsive check-in and history layout

## Data and security

Migration `202610040009_reflection_hub.sql` adds the authenticated `save_daily_reflection(...)` workflow. It resolves the signed-in user's account, validates date and text limits, and atomically upserts one entry per account and day.

The existing row-level security on `journal_entries` remains active. The function uses invoker security and grants execution only to authenticated users.

## Verification status

- ESLint passed
- Next.js production build and TypeScript validation passed
- All nine migrations executed in embedded PostgreSQL
- Reflection creation, same-day update, ratings, and prompt persistence passed
- Row-level read/write isolation passed across all 36 account-scoped tables

No demonstration records were written to the user's cloud account during local verification.
