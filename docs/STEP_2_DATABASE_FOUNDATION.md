# Step 2 — Database foundation

## Outcome

The production application now has an executable PostgreSQL/Supabase data model for the complete eight-hub product. It is not connected to a cloud project yet; that requires the authentication and environment decisions in Step 3.

## Ownership and isolation

Each authenticated user receives one personal account, profile, preferences row, and all eight enabled hubs. Every user-owned record carries `account_id`.

Relationships use composite foreign keys such as `(account_id, project_id)`. This blocks cross-account links at the database layer even if application code sends the wrong ID. Row-level security independently blocks cross-account reads and writes.

Operational tables for notification delivery and imports are read-only to users. Trusted server functions will create and update those records later.

## Hub-to-table map

| Hub or surface | Canonical tables |
| --- | --- |
| Global workflow | `areas`, `inbox_items`, `tasks`, `task_occurrences`, `calendar_events`, `weekly_reviews`, `review_items` |
| Plan | `tasks`, `task_occurrences`, `calendar_events` |
| Outcomes | `projects`, `project_milestones`, `goals`, `goal_measurements` |
| Routines | `habits`, `habit_logs` |
| Learning & Knowledge | `study_items`, `learning_items`, `notes` |
| Reflection | `journal_entries` |
| Money | `budgets`, `transactions`, `subscriptions` |
| Health & Performance | `workouts`, `health_metrics`, `health_metric_entries` |
| Lifestyle | `shopping_items`, `recipes`, `watch_items` |
| Automation | `notification_rules`, `notification_queue`, `delivery_attempts` |
| Migration | `import_jobs`, `import_row_results` |

## Trust and recovery features

- All mutable records use `timestamptz`, `updated_at`, and an incrementing `version` for conflict detection.
- Recoverable content uses `deleted_at`; archivable content also uses `archived_at`.
- Accounts contain `deletion_requested_at` and `purge_after`, supporting the planned 30-day recovery window.
- Notification rules cannot be enabled without a consent timestamp.
- Financial values use fixed-precision `numeric`, never floating point.
- Journal, money, health, and free-text data receive the same account isolation as tasks.
- Import source fingerprints and row identities support idempotent retry.

## Migration policy

Migrations are forward-only and immutable after deployment:

1. `202610040001_initial_schema.sql` creates the schema, constraints, indexes, and concurrency triggers.
2. `202610040002_security_and_bootstrap.sql` creates account bootstrap, grants, and row-level policies.

Future changes use a new numbered migration. Destructive changes follow expand → migrate → contract. Seed data is separate from migrations and is only for local development.

## Verification

Run:

```bash
pnpm db:verify
```

The embedded PostgreSQL test executes both migrations and verifies:

- user bootstrap creates two isolated accounts and eight hubs per account;
- a user can read and write their own task;
- another user cannot see or write that task;
- composite foreign keys reject a cross-account project link;
- updates increment the record version;
- row-level security is enabled on every public table.

This is a real PostgreSQL execution test, but a final `supabase db reset` and hosted-project migration remain required when a Supabase project is selected in Step 3.

## Deployment boundary

No external database, credentials, or cloud account was created in this step. The browser application continues to use its explicit demo adapter until authentication and Supabase client/server adapters are added.
