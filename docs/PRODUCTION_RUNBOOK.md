# Production runbook

## Required environment

Configure these values in the hosting platform. Never add them to source control.

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `NEXT_PUBLIC_SITE_URL` — the canonical HTTPS origin, without a trailing path
- `REGISTRATION_MODE` — leave unset or set to `invite_only`; use `public` only after CAPTCHA and production email delivery pass verification
- `CAPTCHA_REQUIRED` — `true` in production
- `NEXT_PUBLIC_TURNSTILE_SITE_KEY` — the browser-safe site key for the production-hostname-restricted Cloudflare widget

Keep the Turnstile secret out of Vercel and local application files. Store it only in Supabase Authentication → Attack Protection. Activate the app-side CAPTCHA gate before enabling Supabase enforcement so sign-in never has an unprotected or unusable transition window.

Add the production callback URL to the Supabase authentication redirect allowlist. Google OAuth must also use the same production origin.

Current production origin: `https://mylifeosplanner.com`. Current authentication callback: `https://mylifeosplanner.com/auth/callback`.

Production authentication email uses Resend through `smtp.resend.com` with the sender `LIFE OS <no-reply@auth.mylifeosplanner.com>`. Keep the API key only in Supabase's encrypted SMTP password field. Before declaring email ready, confirm that Resend marks the domain verified, send one approved magic-link test, verify delivery in Resend and the recipient inbox, and inspect bounce/complaint reporting.

## Pre-deploy gate

Run from a clean checkout:

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm run db:verify
pnpm build
```

Apply pending migrations in filename order. Confirm each migration on a staging project before production. The application is ready only when `/api/health` returns HTTP 200 with `{"status":"ok"}`.

After deployment, run:

```bash
BASE_URL=https://your-domain.example pnpm run smoke
```

Then complete one authenticated flow: sign in, create a temporary Inbox item, process it into Today, refresh, and confirm the item belongs only to that account.

Also verify `/privacy`, `/terms`, and `/support`; download one authenticated export and confirm it parses as JSON. Inspect the account-deletion form without submitting it against a production identity.

## Rollback and recovery

Code rollback:

1. Redeploy the last known-good commit.
2. Confirm `/`, `/login`, `/app`, and `/api/health`.
3. Record the failed release and the visible user impact.

Database recovery:

- Treat applied migrations as forward-only. Do not manually reverse a migration on production.
- Before a destructive or data-transforming migration, create and verify a Supabase backup or point-in-time recovery checkpoint.
- If a migration adds functions or nullable structures and the previous application remains compatible, roll back code first and leave the additive schema in place.
- If data integrity is affected, stop writes, preserve logs, and restore through Supabase recovery tooling before reopening access.

## Incident response

1. Check the hosting provider status and `/api/health`.
2. Check Supabase Auth, Database, and API health.
3. Separate authentication failures from database failures and UI regressions.
4. Avoid logging magic-link tokens, OAuth codes, cookies, email addresses, journal text, financial records, or health observations.
5. If account isolation is ever in doubt, disable the affected deployment until RLS is reverified.

## Launch-day checks

- Production environment variables are present and point to the intended Supabase project.
- Auth redirect URLs use the final HTTPS domain.
- Supabase email and OAuth rate limits are reviewed.
- Supabase global signup remains disabled until public-registration CAPTCHA is live and tested.
- Backups or point-in-time recovery are enabled and tested.
- A real mobile browser and one desktop browser complete the critical signed-in flow.
- An owner is assigned to hosting, Supabase, email delivery, and incident response.
