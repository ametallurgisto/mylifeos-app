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
