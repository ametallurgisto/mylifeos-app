import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { GET as association } from "../src/app/.well-known/apple-app-site-association/route.ts";
import { GET, POST } from "../src/app/api/account/delete/route.ts";
import { executeAccountDeletion } from "../src/lib/account-delete-core.ts";
import { createAppleClientSecret, isAppleRevocationConfigured, revokeAppleAuthorizationCode } from "../src/lib/apple-revocation.ts";
import { extractBearerToken, resolveAuthenticatedSupabaseClient } from "../src/lib/supabase/bearer.ts";
import { buildDomainFixtures } from "../scripts/export-domain-fixtures.mjs";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const env = {
  APPLE_TEAM_ID: "A123456789", APPLE_KEY_ID: "B123456789",
  APPLE_PRIVATE_KEY: privateKeyPem.replace(/\n/g, "\\n"), APPLE_SERVICES_ID: "com.example.web",
};
const bundleId = "com.ahmedkhalaf.mylifeos";
const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString());

test("Apple client secret is a verifiable five-minute ES256 JWT", () => {
  const nowSeconds = 1798718400;
  const secret = createAppleClientSecret({
    teamId: env.APPLE_TEAM_ID, keyId: env.APPLE_KEY_ID, clientId: bundleId, privateKeyPem, nowSeconds,
  });
  const [header, payload, signature] = secret.split(".");
  assert.equal(decode(header).alg, "ES256");
  assert.equal(decode(header).kid, env.APPLE_KEY_ID);
  assert.deepEqual(decode(payload), {
    iss: env.APPLE_TEAM_ID, sub: bundleId, aud: "https://appleid.apple.com", iat: nowSeconds, exp: nowSeconds + 300,
  });
  assert.ok(verify("sha256", Buffer.from(header + "." + payload), { key: publicKey, dsaEncoding: "ieee-p1363" },
    Buffer.from(signature, "base64url")));
});

test("Apple exchanges a code and revokes the refresh token or falls back to an access token", async () => {
  for (const platform of ["ios", "web"] as const) {
    const requests: Request[] = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      requests.push(new Request(url, init));
      if (requests.length === 2) return new Response(null);
      return Response.json(platform === "ios" ? { refresh_token: "refresh", access_token: "access" } : { access_token: "access" });
    };
    assert.ok(await revokeAppleAuthorizationCode({ authorizationCode: "code + &", platform, env, fetchImpl }));
    assert.deepEqual(requests.map((r) => r.url), ["https://appleid.apple.com/auth/token", "https://appleid.apple.com/auth/revoke"]);
    const [exchange, revoke] = await Promise.all(requests.map(async (request) => {
      assert.equal(request.method, "POST");
      assert.equal(request.headers.get("content-type"), "application/x-www-form-urlencoded");
      const form = new URLSearchParams(await request.text());
      const client = platform === "ios" ? bundleId : env.APPLE_SERVICES_ID;
      assert.equal(form.get("client_id"), client);
      assert.equal(decode(form.get("client_secret")!.split(".")[1]).sub, client);
      return form;
    }));
    assert.equal(exchange.get("grant_type"), "authorization_code");
    assert.equal(exchange.get("code"), "code + &");
    assert.equal(revoke.get("token_type_hint"), platform === "ios" ? "refresh_token" : "access_token");
    assert.equal(revoke.get("token"), platform === "ios" ? "refresh" : "access");
    assert.equal(revoke.has("code"), false);
  }
});

test("Apple errors stop revocation without exposing provider details", async () => {
  assert.equal(isAppleRevocationConfigured("ios", env), true);
  assert.equal(isAppleRevocationConfigured("web", { ...env, APPLE_SERVICES_ID: " " }), false);
  for (const failure of ["unconfigured", "exchange", "empty", "revoke", "network"]) {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls++;
      if (failure === "network") throw new Error("private provider detail");
      if (failure === "empty") return Response.json({});
      if (failure === "exchange" || calls === 2) return new Response("private provider detail", { status: 400 });
      return Response.json({ refresh_token: "token" });
    };
    assert.equal(await revokeAppleAuthorizationCode({
      authorizationCode: "code", platform: "ios", env: failure === "unconfigured" ? {} : env, fetchImpl,
    }), false);
    assert.equal(calls, failure === "unconfigured" ? 0 : failure === "revoke" ? 2 : 1);
  }
});

test("Apple reauthentication and revocation failures never call deletion", async () => {
  let calls = 0;
  const options = {
    platform: "ios" as const, user: { identities: [{ provider: "apple" }] }, env: {},
    supabase: { async rpc() { calls++; return { data: true, error: null }; } },
  };
  const required = { ok: false, status: 400, error: "apple_reauth_required" };
  assert.deepEqual(await executeAccountDeletion(options), required);
  assert.deepEqual(await executeAccountDeletion({ ...options, user: { app_metadata: { providers: ["email", "apple"] } } }), required);
  assert.deepEqual(await executeAccountDeletion({ ...options, platform: "web", requireAppleRevocation: true }), required);
  const supplied = { ...options, appleAuthorizationCode: "code" };
  assert.deepEqual(await executeAccountDeletion(supplied), { ok: false, status: 503, error: "apple_revocation_unconfigured" });
  assert.deepEqual(await executeAccountDeletion({ ...supplied, env, fetchImpl: async () => new Response(null, { status: 400 }) }),
    { ok: false, status: 502, error: "apple_revocation_failed" });
  assert.equal(calls, 0);
});

test("Deletion orders revocation before the RPC and handles non-Apple, web and RPC failures", async () => {
  const order: string[] = [];
  const options = {
    user: { identities: [{ provider: "apple" }] }, platform: "ios" as const, env,
    supabase: { async rpc(name: string) { order.push(name); return { data: true, error: null }; } },
  };
  const success = { ok: true, status: 200, deleted: true, appleTokenRevoked: false };
  assert.deepEqual(await executeAccountDeletion({ ...options, appleAuthorizationCode: "code", fetchImpl: async (url) => {
    order.push(String(url).split("/").pop()!);
    return Response.json({ refresh_token: "refresh" });
  } }), { ...success, appleTokenRevoked: true });
  assert.deepEqual(order, ["token", "revoke", "delete_own_account"]);
  assert.deepEqual(await executeAccountDeletion({ ...options, platform: "web" }), success);
  assert.deepEqual(await executeAccountDeletion({ ...options, requireAppleRevocation: false }), success);
  assert.deepEqual(await executeAccountDeletion({ ...options, user: {} }), success);
  for (const rpc of [async () => ({ data: null, error: "private" }), async () => ({ data: false, error: null }),
    async () => { throw new Error("private"); }]) {
    assert.deepEqual(await executeAccountDeletion({ ...options, user: {}, supabase: { rpc } }),
      { ok: false, status: 500, error: "delete_failed" });
  }
});

test("Universal Links restrict paths and omit invalid team identifiers", async (t) => {
  const previous = process.env;
  t.after(() => { process.env = previous; });
  process.env = { ...previous };
  delete process.env.APPLE_TEAM_ID;
  delete process.env.APPLE_BUNDLE_ID;
  const empty = { applinks: { details: [] }, webcredentials: { apps: [] } };
  assert.deepEqual(await association().json(), empty);
  process.env.APPLE_TEAM_ID = "bad";
  assert.deepEqual(await association().json(), empty);
  process.env.APPLE_TEAM_ID = " " + env.APPLE_TEAM_ID + " ";
  for (const bundle of [bundleId, "com.example.test"]) {
    if (bundle !== bundleId) process.env.APPLE_BUNDLE_ID = " " + bundle + " ";
    const response = association();
    const apps = [env.APPLE_TEAM_ID + "." + bundle];
    assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
    assert.equal(response.headers.get("cache-control"), "public, max-age=3600");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(await response.json(), {
      applinks: { details: [{ appIDs: apps, components: [{ "/": "/auth/callback" }, { "/": "/app/*" }] }] },
      webcredentials: { apps },
    });
  }
});

const url = "http://localhost/api/account/delete";
test("Malformed and rejected Bearer credentials cannot fall back to cookies", async (t) => {
  const previous = process.env;
  t.after(() => { process.env = previous; });
  process.env = { ...previous, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test" };
  const requests: Request[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    requests.push(request);
    if (request.headers.get("authorization") !== "Bearer valid.jwt.value") {
      return Response.json({ message: "invalid token" }, { status: 401 });
    }
    return Response.json(request.url.endsWith("/user") ? { id: "owner" } : true);
  });
  const request = (authorization: string) => new Request(url, { headers: { authorization, cookie: "session=test" } });
  assert.equal(extractBearerToken(new Request(url)), null);
  for (const malformed of ["", "Basic abc", "Bearer", "Bearer token extra", "bearer abc"]) {
    assert.equal(extractBearerToken(request(malformed)), null);
    assert.equal(await resolveAuthenticatedSupabaseClient(request(malformed)), null);
  }
  assert.equal(requests.length, 0);
  assert.equal(await resolveAuthenticatedSupabaseClient(request("Bearer rejected")), null);
  const valid = request("Bearer   valid.jwt.value");
  assert.equal(extractBearerToken(valid), "valid.jwt.value");
  const auth = await resolveAuthenticatedSupabaseClient(valid);
  assert.equal(auth?.user.id, "owner");
  await auth!.supabase.rpc("delete_own_account");
  assert.deepEqual(requests.map((r) => new URL(r.url).pathname), ["/auth/v1/user", "/auth/v1/user", "/rest/v1/rpc/delete_own_account"]);
  assert.equal(requests[2].headers.get("authorization"), "Bearer valid.jwt.value");
  assert.ok(requests.every((r) => !r.headers.has("cookie")));
});

test("Deletion validates the confirmation and counts raw bytes across chunks before authenticating", async () => {
  assert.equal(GET().status, 405);
  assert.equal(GET().headers.get("allow"), "POST");
  const post = (body: BodyInit, type = "application/json") => POST(new Request(url, {
    method: "POST", headers: { "Content-Type": type, "Content-Length": "1", authorization: "invalid" }, body, duplex: "half",
  } as RequestInit));
  const valid = JSON.stringify({ confirm: "DELETE MY LIFE OS DATA" });
  assert.equal((await post(valid, "text/plain")).status, 415);
  for (const body of ["{", "{}", '{"confirm":"delete"}', JSON.stringify({ ...JSON.parse(valid), appleAuthorizationCode: " " }),
    JSON.stringify({ ...JSON.parse(valid), platform: "android" })]) {
    assert.equal((await post(body)).status, 400);
  }
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(Buffer.from("é".repeat(8192)));
      controller.enqueue(Buffer.from("x"));
      controller.close();
    },
  });
  assert.equal((await post(stream)).status, 413);
  const response = await post(valid.padEnd(16384), "application/json; charset=utf-8");
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});

test("Swift fixtures match live domain calculations byte for byte", async () => {
  const file = await readFile(new URL("../shared/test-fixtures/domain-fixtures.json", import.meta.url), "utf8");
  assert.equal(file, JSON.stringify(buildDomainFixtures(), null, 2) + "\n");
});
