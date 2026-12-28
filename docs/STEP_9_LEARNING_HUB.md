# Step 9 — Learning hub

The Learning hub turns scattered books, courses, podcasts, articles, and videos into a small active shelf and a low-pressure saved queue.

## Product principles

- Saved does not mean scheduled.
- A small active shelf reduces context switching and choice overload.
- Progress should reveal the next stopping point, not create performance pressure.
- Pausing or releasing a resource is a valid decision.
- One useful takeaway can be more valuable than forced completion.

## Implemented experience

- Dedicated Learning navigation on desktop and mobile
- Active shelf, saved queue, and completed-resource sections
- Resource formats for books, courses, podcasts, articles, videos, and other material
- Optional creator, source link, and total progress units
- One-tap start, pause, unit logging, and completion controls
- Linked takeaway notes with an intentionally short prompt
- Progress and library summaries without streaks or overdue states
- Responsive resource and takeaway composers
- Optimistic progress feedback with rollback on failed cloud writes

## Data and security

Migration `202610040008_learning_hub.sql` adds three authenticated workflows:

- `create_learning_item(...)` creates an account-scoped saved resource.
- `update_learning_progress(...)` validates ownership, progress bounds, lifecycle dates, and status transitions.
- `add_learning_note(...)` creates an account-scoped note linked to its learning resource.

The existing row-level security and account-scoped relationships remain active. Database verification covers resource creation, progress, completion, linked takeaways, and cross-account isolation.

## Verification status

- ESLint passed
- Next.js production build and TypeScript validation passed
- All eight migrations executed in embedded PostgreSQL
- Learning resource, progress, completion, and takeaway workflows passed
- Row-level read/write isolation passed across all 36 account-scoped tables
- Migration applied successfully to the configured Supabase project
- Live desktop and compact responsive browser rendering passed
- Resource and takeaway composers were exercised in the live preview

No demonstration records were written to the user's cloud account.

