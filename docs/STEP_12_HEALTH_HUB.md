# Step 12 — Health hub

The Health hub supports personal observation of health signals, recovery context, and movement without diagnostic interpretation or streak pressure.

## Product principles

- Personal observations are not medical conclusions.
- Users choose which signals are useful; nothing is mandatory.
- Numeric, short-text, and yes/no signals accommodate different needs.
- Gentle movement counts and missed days do not create debt.
- The interface should make patterns easier to notice without implying causation.

## Implemented experience

- Dedicated Health navigation on desktop and mobile
- Custom numeric, text, and yes/no health signals
- Latest values, prior-direction indicators, and lightweight recent history bars
- Movement sessions with optional duration, effort, and contextual notes
- Summary of observed signals, recent check-ins, sessions, and movement minutes
- Unified composer for signal logging, new signals, and movement activity
- Explicit personal-organization and non-diagnostic boundaries
- Responsive desktop and compact layouts

## Data and security

Migration `202610040011_health_hub.sql` adds authenticated workflows for creating health signals, logging typed values, and recording movement. Each workflow resolves the authenticated account, validates value types and limits, and uses the existing row-level security policies.

## Verification status

- ESLint passed
- Next.js production build and TypeScript validation passed
- All eleven migrations executed in embedded PostgreSQL
- Numeric and boolean signals, movement logging, and value persistence passed
- Row-level read/write isolation passed across all 36 account-scoped tables

This feature is for personal organization. It does not provide diagnosis, treatment, or emergency guidance. No demonstration health records were written to the user's cloud account during local verification.
