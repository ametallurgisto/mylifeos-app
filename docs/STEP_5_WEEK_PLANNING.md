# Step 5 — Week planning

The Week view extends the daily loop without turning the planner into a crowded calendar.

## Delivered

- Seven-day view based on the account's preferred week start.
- Per-day planned minutes and capacity indicators.
- Clear, non-punitive warnings when a day exceeds its capacity.
- Unscheduled backlog for work that does not need a date yet.
- Accessible task movement through labelled day selectors.
- Today and Week update together immediately when a task moves.
- Mobile horizontal day navigation with a persistent primary navigation bar.
- Connection-failure recovery that restores the previous schedule instead of leaving the interface locked.

## Database workflow

Migration `202610040004_week_planning.sql` adds the authenticated `reschedule_task(uuid, date)` workflow. It:

- relies on row-level security for account isolation;
- locks the selected task during the change;
- recalculates its priority rank for the destination day;
- supports returning a task to the unscheduled backlog.

## Verification completed

- All four migrations execute in the embedded PostgreSQL suite.
- The Week rescheduling workflow passes authenticated-account and RLS verification.
- ESLint and the optimized Next.js production build pass.
- The migration was applied successfully to the live Master Planner Supabase project.
- The live cloud task was moved to another day, confirmed after reload, and returned to Today.
- The final account state is unchanged from before the round-trip test.
- Desktop and mobile Week layouts were visually inspected.

## Next product step

Build the guided Weekly Review: celebrate completed work, process unresolved items, decide what to reschedule or release, and choose the next week's three outcomes.
