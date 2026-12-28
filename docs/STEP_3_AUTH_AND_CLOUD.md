# Step 3 — Authentication and cloud connection

## Implemented locally

- Supabase browser and server clients using `@supabase/ssr`
- Cookie-based PKCE sessions refreshed through Next.js 16 `proxy.ts`
- Google OAuth initiation and secure code-exchange callback
- Email magic-link request and token-hash confirmation route
- Protected `/app` route with a server-side authorization check
- Account-aware data-access layer and `SupabasePlannerRepository`
- Cloud-backed Today reads, priority completion, and Quick Capture
- Zod validation for email, UUID, boolean, and free-text inputs
- Sign-out action
- Security headers and environment validation
- Graceful disconnected state while project credentials are absent

## External checkpoint

No Supabase or Google Cloud resource has been created. Connecting the application requires user-owned accounts and choices about project organization and hosting region.

The required browser-safe values are:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
NEXT_PUBLIC_SITE_URL=http://localhost:4174
```

Never place a Supabase service-role or secret key in any `NEXT_PUBLIC_*` variable. `.env.local` is ignored by Git.

## Supabase project setup

1. Create or select a Supabase project and record its project URL and publishable key.
2. Apply the two SQL files in `supabase/migrations` in filename order.
3. Set the Auth Site URL for the active environment.
4. Add these local redirect URLs:
   - `http://localhost:4174/auth/callback`
   - `http://127.0.0.1:4174/auth/callback`
   - `http://localhost:4174/auth/confirm`
   - `http://127.0.0.1:4174/auth/confirm`
5. For PKCE email links, set the Magic Link template target to:

```html
<a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=magiclink">Sign in to Master Planner</a>
```

6. Keep project-wide signup disabled during the private beta. Create or invite approved accounts administratively, and leave `REGISTRATION_MODE=invite_only` (or unset) in the application.
7. Cloudflare Turnstile is configured and verified end to end for passwordless sign-in. Before public registration, connect and test production SMTP, then explicitly enable both Supabase signup and `REGISTRATION_MODE=public`.

Production CAPTCHA and email verification completed on 6 October 2026: the managed Cloudflare widget permits the verified custom hostname `mylifeosplanner.com` while retaining the prior Vercel hostname during transition, the app requires and forwards a fresh token, Supabase Attack Protection is enabled, and a real invite-only magic-link request passed the protected flow. Resend marked the branded email delivered, and the recipient confirmed that the token-hash link completed sign-in successfully. Supabase's Site URL is `https://mylifeosplanner.com`, and `https://mylifeosplanner.com/auth/callback` is allowlisted.
8. Keep sign-in and token-verification limits conservative. Production currently uses 10 requests per five minutes for each, while email-link requests retain Supabase's per-user cooldown.

## Google sign-in setup

1. Create a Google OAuth web client in the Google Auth Platform console.
2. Add the application origin as an authorized JavaScript origin.
3. Add the Supabase project callback shown on the Google provider page as an authorized redirect URI.
4. Store the Google Client ID and Client Secret only in the Supabase provider configuration.
5. Enable the Google provider in Supabase.

The application does not request Google Drive, Calendar, or offline access. It uses Google only to authenticate identity.

## Connection acceptance test

After credentials are connected:

1. Request an email magic link and complete sign-in.
2. Confirm that one account, profile, preferences row, and eight enabled hubs are created.
3. Open `/app` and confirm Today loads from PostgreSQL.
4. Complete a priority, reload, and confirm it remains complete.
5. Quick-capture an item, reload, and confirm the Inbox count increases.
6. Sign out and confirm `/app` redirects to `/login`.
7. Sign in with a second test account and confirm it cannot see the first account's records.
8. Enable Google sign-in and repeat the session test.

The hosted end-to-end test cannot be marked complete until these steps run against the selected Supabase project.
