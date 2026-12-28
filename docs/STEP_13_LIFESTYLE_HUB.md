# Step 13 — Lifestyle hub

The eighth hub brings shopping, recipes, and a watchlist into one low-pressure place. Its central rule is that saved items are not scheduled obligations.

## Included

- Shopping items grouped by category, with quantities and reversible purchase check-offs
- A recipe shelf with ingredient previews, short methods, favorites, and optional source links
- A watchlist with saved, watching, and completed states plus lightweight progress notes
- One three-mode capture dialog for shopping items, recipes, and media
- Responsive desktop and compact layouts
- Public demo behavior that remains local and never writes sample records to Supabase

## Cloud workflows

Migration `202610040012_lifestyle_hub.sql` adds five authenticated, account-scoped functions:

- `create_shopping_item`
- `set_shopping_purchased`
- `create_recipe`
- `create_watch_item`
- `update_watch_status`

Each function resolves the signed-in account from `auth.uid()`, validates bounded inputs, uses `security invoker`, clears the search path, and grants execution only to authenticated users.

## Verification

- ESLint passes
- The production Next.js build passes
- All twelve migrations execute in the embedded PostgreSQL verifier
- Lifestyle creation and status-update workflows pass
- Row-level security remains enabled across all 36 public account-scoped tables
- Desktop and compact browser flows render correctly
- Shopping completion updates optimistically and the capture dialog exposes all three item types

The eight-hub product architecture is now functionally represented end to end. The next phase should focus on production hardening, not adding more modules.
