# Step 11 — Money hub

The Money hub reduces financial mental load by combining a monthly overview, category guardrails, recent activity, and recurring commitments.

## Product principles

- Visibility comes before optimization.
- A category budget is a guardrail, not a moral score.
- The interface should answer “what is safe to spend?” without requiring mental arithmetic.
- Quick capture matters more than perfect categorization.
- Recurring commitments should be visible before they become surprises.

## Implemented experience

- Dedicated Money navigation on desktop and mobile
- Monthly income, spending, upcoming commitments, and estimated safe-to-spend summary
- Category guardrails with used, remaining, and near-limit signals
- Recent income and expense activity
- Upcoming recurring commitments with renewal dates and cadence
- Unified composer for transactions, category guardrails, and recurring commitments
- Optional transaction categories, notes, and guardrail assignment
- Responsive desktop and compact layouts

## Data and security

Migration `202610040010_money_hub.sql` adds three authenticated workflows:

- `create_money_transaction(...)`
- `create_money_budget(...)`
- `create_money_subscription(...)`

Each workflow resolves the signed-in user's account, validates amounts and currency codes, and relies on the existing row-level security policies. Cross-account budget assignment is rejected.

## Verification status

- ESLint passed
- Next.js production build and TypeScript validation passed
- All ten migrations executed in embedded PostgreSQL
- Budget, expense, income, subscription, and total calculations passed
- Row-level read/write isolation passed across all 36 account-scoped tables

No demonstration records were written to the user's cloud account during local verification.
