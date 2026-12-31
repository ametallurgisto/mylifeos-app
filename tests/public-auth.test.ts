import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("login presents Google as the primary free public-beta entry point", async () => {
  const form = await readFile(new URL("../src/app/login/auth-form.tsx", import.meta.url), "utf8");
  assert.match(form, /Continue with Google/);
  assert.match(form, /Free during public beta/);
  assert.match(form, /No payment method required/);
  assert.doesNotMatch(form, /Private beta access/);
});

test("Google OAuth requests only identity scopes and returns through the server callback", async () => {
  const actions = await readFile(new URL("../src/app/login/actions.ts", import.meta.url), "utf8");
  assert.match(actions, /provider: "google"/);
  assert.match(actions, /redirectTo: `\$\{getSiteUrl\(\)\}\/auth\/callback\?next=\/app`/);
  assert.doesNotMatch(actions, /access_type: ["']offline["']/);
  assert.doesNotMatch(actions, /provider_refresh_token/);
});

test("public registration is documented without exposing server secrets", async () => {
  const envExample = await readFile(new URL("../.env.example", import.meta.url), "utf8");
  assert.match(envExample, /REGISTRATION_MODE=public/);
  assert.match(envExample, /NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true/);
  assert.doesNotMatch(envExample, /NEXT_PUBLIC_GOOGLE_CLIENT_SECRET/);
});

const readSource = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("Apple OAuth mirrors Google: identity only, server callback, no offline tokens", async () => {
  const actions = await readSource("src/app/login/actions.ts");
  const apple = actions.match(/export async function signInWithApple\(\) \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(apple, /if \(!isSupabaseConfigured\(\)\) redirect\("\/login\?error=not-configured"\)/);
  assert.match(apple, /provider: "apple"/);
  assert.match(apple, /redirectTo: `\$\{getSiteUrl\(\)\}\/auth\/callback\?next=\/app`/);
  assert.doesNotMatch(apple, /access_type|offline|refresh_token|scopes|queryParams/);
});

test("Sign in with Apple stays off until its flag is enabled and is wired through the login page", async () => {
  const [registration, page, form] = await Promise.all([
    readSource("src/lib/registration.ts"),
    readSource("src/app/login/page.tsx"),
    readSource("src/app/login/auth-form.tsx"),
  ]);
  assert.match(registration, /export function isAppleAuthEnabled\(\) \{\s*return process\.env\.NEXT_PUBLIC_APPLE_AUTH_ENABLED === "true";\s*\}/);
  assert.match(page, /appleEnabled=\{isAppleAuthEnabled\(\)\}/);
  assert.match(form, /appleEnabled = false/);
  assert.match(form, /appleEnabled\?: boolean/);
  assert.match(form, /googleEnabled \|\| appleEnabled/);
  assert.match(form, /<form action=\{signInWithApple\}>/);
  assert.match(form, /className="apple-button"/);
  assert.match(form, /Continue with Apple/);
  assert.match(form, /Already use LIFE OS\? Sign in the same way so your planner stays connected\./);
});

test("Apple server credentials are documented without a browser-exposed secret", async () => {
  const [envExample, gitignore] = await Promise.all([readSource(".env.example"), readSource(".gitignore")]);
  assert.match(envExample, /^NEXT_PUBLIC_APPLE_AUTH_ENABLED=false$/m);
  assert.match(envExample, /^APPLE_BUNDLE_ID=com\.ahmedkhalaf\.mylifeos$/m);
  for (const name of ["APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY", "APPLE_SERVICES_ID"]) {
    assert.match(envExample, new RegExp(`^${name}=`, "m"));
  }
  assert.doesNotMatch(envExample, /NEXT_PUBLIC_\w*(?:SECRET|PRIVATE_KEY)/);
  assert.match(gitignore, /^supabase\/\.temp\/$/m);
});

test("legal pages describe the open public beta on web and iOS", async () => {
  for (const path of ["src/app/terms/page.tsx", "src/app/privacy/page.tsx"]) {
    const page = await readSource(path);
    assert.doesNotMatch(page, /private[\s-]+beta/i, path);
    assert.doesNotMatch(page, /invit(?:ation|e)[\s-]+only/i, path);
    assert.match(page, /Effective 31 December 2026/, path);
    assert.match(page, /mylifeosplanner\.com/, path);
    assert.match(page, /MyLifeOS/, path);
    assert.match(page, /Ahmed Khalaf/, path);
  }
});

test("terms cover open access, connections, manual logs, and self-service deletion", async () => {
  const terms = await readSource("src/app/terms/page.tsx");
  assert.match(terms, /free during (?:the )?public beta/i);
  assert.match(terms, /no payment method (?:is )?required/i);
  assert.match(terms, /AI and Capture connections/);
  assert.match(terms, /Apple HealthKit/);
  assert.match(terms, /bank/);
  assert.match(terms, /immediate and irreversible/);
});

test("privacy notice discloses Apple sign-in, on-device storage, and manual logs", async () => {
  const privacy = await readSource("src/app/privacy/page.tsx");
  for (const disclosure of [
    /MyLifeOS/,
    /Sign in with Apple/,
    /Hide My Email/,
    /revoke/,
    /Keychain/,
    /Face ID/,
    /local notifications/,
    /Quiet Hours/,
    /Health and Money hubs are manual logs/,
    /does not access Apple HealthKit/,
    /does not link to banks/,
    /does not process payments/,
    /los_cap_/,
    /los_ai_/,
    /SHA-256/,
    /cannot be undone/,
  ]) assert.match(privacy, disclosure);
});

test("shared theme metadata avoids operating-system version names", async () => {
  const appearance = await readSource("src/lib/appearance.ts");
  assert.doesNotMatch(appearance, /iOS 27\.3/);
  assert.match(appearance, /Deep nocturnal liquid glass/);
});
