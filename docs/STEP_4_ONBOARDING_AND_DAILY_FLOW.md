# Step 4 — Onboarding and the daily loop

This step turns the authenticated shell into a usable daily product.

## Delivered

- New accounts are routed through a calm three-part onboarding flow.
- Onboarding stores the preferred display name, timezone, realistic daily capacity, week start, guided mode, and reduced-motion preference.
- Incomplete accounts cannot enter the protected planner until onboarding is complete.
- The primary navigation now switches between Today and Inbox without leaving the calm front door.
- Quick Capture adds a durable cloud Inbox item.
- Inbox items can be converted into a scheduled Today task with a smallest next action, time estimate, energy level, and priority rank.
- Inbox conversion is atomic: the task is created and the source capture is resolved in one database transaction.
- Inbox items can also be dismissed without hard deletion.
- Today tasks can be created directly and completed from the priority list.

## Database workflow

Migration `202610040003_onboarding_and_inbox_workflows.sql` adds two authenticated, row-level-security-aware RPCs:

- `complete_onboarding(...)`
- `process_inbox_to_task(...)`

Both validate their important inputs in PostgreSQL as well as in the application.

## Verification completed

- ESLint passes.
- The optimized Next.js production build passes.
- The embedded PostgreSQL suite executes all three migrations and verifies onboarding, Inbox processing, permissions, cross-account isolation, foreign keys, record versioning, and RLS on all 36 public tables.
- The migration was applied successfully to the configured Master Planner Supabase project.
- A live authenticated browser test completed onboarding and converted the existing cloud capture into a 5-minute, low-energy Today task.
- The resulting Today view was visually inspected at desktop and mobile breakpoints.

## Next product step

Build the Week view and weekly review loop on the same repository and transaction boundaries, then add notification rules only after those workflows are stable.
