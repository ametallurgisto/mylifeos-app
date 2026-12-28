# Step 7 — Outcomes hub

The first detailed life-system hub is now a functional, account-scoped vertical slice rather than a static dashboard.

## Product loop

The Outcomes hub uses one deliberately simple chain:

1. Name a meaningful goal.
2. Add an optional measurable target and date.
3. Connect a supporting project and define what “done” means.
4. Add the first milestone.
5. Send the project’s smallest next action into Today.

This keeps long-range planning connected to the daily interface. A user does not need to finish a large planning form before the system becomes useful.

## Implemented experience

- Dedicated Outcomes navigation on desktop and mobile
- Calm empty state that asks for one result, not a complete life plan
- Four summary signals: active goals, projects, linked actions, and upcoming milestones
- Measurable goal progress bars when a numeric target exists
- Nested project cards with desired outcomes and task counts
- Accessible milestone completion controls
- A project-level **Next action** control that creates a linked Today task
- Responsive creation dialog for goal, project, and first milestone
- Required-field and server-side validation

## Data and security

Migration `202610040006_outcomes_hub.sql` adds the goal-to-project relationship and two authenticated workflows:

- `create_outcome(...)` creates a goal, optional project, and optional first milestone atomically.
- `set_milestone_completion(...)` updates only milestones in the signed-in user’s account.

The existing row-level security, composite account foreign keys, and restricted function grants remain in force. The embedded PostgreSQL verification proves the linked creation workflow, milestone completion, and cross-account isolation.

## Verification completed

- ESLint passed
- All six migrations executed in embedded PostgreSQL
- Atomic Outcomes creation and milestone completion passed
- Row-level read/write isolation passed
- Production TypeScript build passed
- Migration applied successfully to the configured Supabase project
- Protected `/app` Outcomes navigation inspected in the live browser
- Empty state, creation dialog, and required-field validation inspected
- Desktop and 390×844 mobile layouts inspected

The live verification intentionally did not create sample goals in the user’s real account.
