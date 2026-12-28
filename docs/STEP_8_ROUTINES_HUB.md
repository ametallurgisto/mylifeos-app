# Step 8 — Routines hub

The Routines hub is designed for consistency without punishment, especially for people with ADHD, variable energy, or interrupted schedules.

## Product principles

- A routine may have a **full version** and a **minimum version**.
- Completing the minimum version counts as useful evidence.
- Intentional rest is recorded separately from completion.
- Missing a day never destroys progress or resets a visible streak.
- The interface always offers a direct way to resume today.

## Implemented experience

- Dedicated Routines navigation on desktop and mobile
- Weekly evidence view for every active routine
- Full, minimum, and intentional-rest check-ins
- Flexible cadence choices: daily, weekdays, weekly, or a custom weekly target
- Progress toward a weekly target without streak-loss language
- Calm empty state that asks for one supportive rhythm
- Responsive routine creation dialog
- Immediate optimistic feedback with rollback on failed cloud writes
- Accessible button groups and descriptive day-level status labels

## Data and security

Migration `202610040007_routines_hub.sql` adds two authenticated workflows:

- `create_routine(...)` validates and creates an account-scoped routine with its minimum version and cadence.
- `log_routine(...)` idempotently inserts or updates one daily check-in as full, minimum, or intentional rest.

The existing row-level security and account-scoped composite relationships remain active. The embedded PostgreSQL verification covers creation, same-day upsert behavior, and cross-account isolation.

## Verification status

- ESLint passed
- All seven migrations executed in embedded PostgreSQL
- Routine creation and daily check-in upsert passed
- Row-level read/write isolation passed
- Migration applied successfully to the configured Supabase project
- Next.js production build and TypeScript validation passed
- Live desktop and compact responsive browser rendering passed
- Routine composer controls and unauthenticated error rollback were exercised in the live preview

The initial build interruption was traced to macOS offloading dependency files as iCloud placeholders. Verification was completed from a clean, locked dependency installation without changing the application source or adding test records to the user's cloud account.
