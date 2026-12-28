# Step 6 — Guided Weekly Review

The Weekly Review closes the core planning loop without scores, streaks, or guilt.

## Delivered

1. **Celebrate** — shows completed work and accepts an optional personal win.
2. **Loose ends** — shows open tasks and Inbox volume, with a decision for every task: keep it, move it to next Monday, or return it to the backlog.
3. **Outcomes** — requires one meaningful outcome and permits no more than three.
4. **Intention** — captures an optional decision-making intention and summarizes planned changes before submission.

The review also includes:

- keyboard-accessible progress navigation;
- validation before moving past the outcomes step;
- a mobile layout with all five primary actions;
- recovery messaging when the connection is interrupted;
- a completed state that closes the week without productivity scoring.

## Atomic database workflow

Migration `202610040005_weekly_review.sql` adds `complete_weekly_review(...)`. In one transaction it:

- validates the week, response lengths, and one-to-three outcomes;
- creates or completes the account's weekly review;
- stores four guided response records;
- applies authenticated task decisions for the next week or backlog;
- rolls back everything if any decision is invalid.

The workflow uses row-level security and verifies that every task belongs to the authenticated account.

## Verification completed

- All five migrations execute in the embedded PostgreSQL suite.
- The full review transaction, stored responses, task decisions, and account isolation pass.
- ESLint and the optimized production build pass.
- The live Supabase migration completed successfully.
- All four review steps and validation behavior were exercised in the authenticated browser.
- Desktop and mobile layouts were visually inspected.
- No test review was submitted to the user's live account.

## Next product step

Build the first detailed hub—**Outcomes**—so projects, goals, and milestones feed Today, Week, and Review instead of remaining only schema-level capabilities.
