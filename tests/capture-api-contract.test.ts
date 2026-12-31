import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { safeDateKeyInZone, suggestInboxRouting } from "../src/domain/smart-capture.ts";
import {
  handleCaptureRequest, MAX_CAPTURE_BODY_CHARS, MAX_CAPTURE_PAYLOAD_BYTES, type CaptureRpcClient,
} from "../src/lib/capture-api-core.ts";

const token = "los_cap_" + "a".repeat(41) + "_-";
const text = "Call Sam tomorrow 45m #high";
const capturedAt = "2026-10-07T00:30:00.123456+00:00";
const data = {
  item: { id: "b463402d-cb60-45fd-8612-4ef318313f74", body: text, kind: "capture", source: "api",
    sourceLabel: "Watch", createdAt: capturedAt, version: 1 },
  status: "in_inbox", duplicate: false, timezone: "America/Los_Angeles", currency: "EGP",
  rateLimit: { limit: 60, remaining: 59, resetAt: "2026-10-07T00:31:00Z", dailyLimit: 500, dailyRemaining: 499 },
};

function request(body: BodyInit = JSON.stringify({ text }), headers: Record<string, string> = {}) {
  return new Request("https://local.test/api/capture", {
    method: "POST", body, duplex: "half",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...headers },
  } as RequestInit);
}

function run(req: Request, rpc: CaptureRpcClient["rpc"] = async () => ({ data, error: null })) {
  return handleCaptureRequest(req, { getClient: () => ({ rpc }) });
}

function localOnly(req: Request) {
  let accessed = false;
  return handleCaptureRequest(req, { getClient: () => { accessed = true; throw new Error(); } }).then((response) => {
    assert.equal(accessed, false);
    return response;
  });
}

function checkHeaders(response: Response, status: number) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
}

test("missing, malformed, unknown and revoked tokens receive byte-identical 401 challenges", async () => {
  const missing = request();
  missing.headers.delete("Authorization");
  const responses = [
    await localOnly(missing),
    ...await Promise.all(["Basic abc", `bearer ${token}`, `Bearer  ${token}`, `Bearer ${token}x`, `Bearer ${token.slice(1)}`]
      .map((Authorization) => localOnly(request("invalid JSON", { Authorization })))),
    await run(request(), async () => ({ data: null, error: { message: "invalid_token" } })),
    await run(request(), async () => ({ data: null, error: { message: "secret", code: "28000" } })),
  ];
  for (const response of responses) {
    checkHeaders(response, 401);
    assert.equal(response.headers.get("www-authenticate"), 'Bearer realm="life-os-capture"');
    assert.equal(await response.text(), '{"error":"invalid_token"}');
  }
});

test("only identity-encoded JSON is accepted", async () => {
  for (const headers of [{ "Content-Type": "text/plain" }, { "Content-Type": "application/json-patch+json" }, { "Content-Encoding": "gzip" }]) {
    const req = request();
    for (const [name, value] of Object.entries(headers)) req.headers.set(name, value);
    checkHeaders(await localOnly(req), 415);
  }
  const missing = request();
  missing.headers.delete("Content-Type");
  checkHeaders(await localOnly(missing), 415);
  checkHeaders(await run(request(undefined, { "Content-Type": "Application/JSON; charset=utf-8", "Content-Encoding": "Identity" })), 201);
});

test("stream limit counts bytes, cancels oversized bodies without relying on Content-Length, and accepts the exact boundary", async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    pull(controller) { controller.enqueue(new TextEncoder().encode("🎯".repeat(4096))); },
    cancel() { cancelled = true; },
  });
  const req = request(stream);
  assert.equal(req.headers.get("content-length"), null);
  const response = await localOnly(req);
  checkHeaders(response, 413);
  assert.deepEqual(await response.json(), { error: "payload_too_large" });
  assert(cancelled);
  const exact = JSON.stringify({ text }).padEnd(MAX_CAPTURE_PAYLOAD_BYTES);
  checkHeaders(await run(request(exact)), 201);
  checkHeaders(await localOnly(request(exact + " ", { "Content-Length": "1" })), 413);
});

test("invalid JSON, malformed UTF-8, unsupported fields, NULs and invalid keys fail before client creation", async () => {
  for (const body of ["{", "", new Uint8Array([0xff])]) {
    const response = await localOnly(request(body));
    checkHeaders(response, 400);
    assert.deepEqual(await response.json(), { error: "invalid_json" });
  }
  for (const payload of [null, [], {}, { text: 3 }, { text, accountId: "other" }, { text: " \n " }, { text: "a\0b" },
    { text: "\ud800" }, { text: "x".repeat(MAX_CAPTURE_BODY_CHARS + 1) }]) {
    const response = await localOnly(request(JSON.stringify(payload)));
    checkHeaders(response, 400);
    assert.deepEqual(await response.json(), { error: "invalid_body" });
  }
  for (const dedupeKey of [null, 5, "", "  short  ", "x".repeat(201), "nul\0byte"]) {
    const response = await localOnly(request(JSON.stringify({ text, dedupeKey })));
    checkHeaders(response, 400);
    assert.deepEqual(await response.json(), { error: "invalid_dedupe_key" });
  }
  for (const [key, dedupeKey] of [["short", undefined], ["x".repeat(201), undefined], ["conflicting", "body-key"]] as const) {
    const response = await localOnly(request(JSON.stringify({ text, dedupeKey }), { "Idempotency-Key": key }));
    checkHeaders(response, 400);
    assert.deepEqual(await response.json(), { error: "invalid_dedupe_key" });
  }
  checkHeaders(await run(request(JSON.stringify({ text: "🎯".repeat(MAX_CAPTURE_BODY_CHARS) }))), 201);
});

test("201 hashes trimmed input and keys, strips extra RPC fields and returns safe rate headers", async () => {
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  for (const [bodyKey, headerKey] of [[undefined, undefined], ["request1", undefined], [undefined, "request1"], [" request1 ", "request1"]]) {
    const headers: Record<string, string> = {};
    if (headerKey) headers["Idempotency-Key"] = headerKey;
    const req = request(JSON.stringify({ text: `  ${text}  `, dedupeKey: bodyKey }), headers);
    let received;
    const response = await run(req, async (name, args) => {
      received = { name, args };
      return { data: { ...data, token_hash: "private", item: { ...data.item, account_id: "private" } }, error: null };
    });
    assert.deepEqual(received, { name: "capture_inbox_item_for_token", args: {
      p_token_hash: hash(token), p_body: text, p_body_hash: hash(text),
      p_dedupe_key_hash: headerKey || bodyKey ? hash("request1") : null,
    } });
    checkHeaders(response, 201);
    assert.equal(response.headers.get("x-ratelimit-limit"), "60");
    assert.equal(response.headers.get("x-ratelimit-remaining"), "59");
    assert.equal(response.headers.get("x-ratelimit-reset"), data.rateLimit.resetAt);
    const result = await response.json();
    assert.deepEqual(result, { item: data.item, status: "in_inbox", suggestion: suggestInboxRouting(text, capturedAt, data.timezone, "EGP"),
      duplicate: false, timezone: data.timezone, rateLimit: data.rateLimit });
  }
});

test("200 replays use saved text and the original local capture day, including processed and released items", async () => {
  for (const status of ["in_inbox", "processed", "released"]) {
    const response = await run(request(), async () => ({ data: { ...data, duplicate: true, status }, error: null }));
    checkHeaders(response, 200);
    const result = await response.json();
    assert.equal(result.duplicate, true);
    assert.equal(result.status, status);
    assert.equal(result.suggestion.targetDate, "2026-10-07");
    assert.equal(result.suggestion.title, "Call Sam");
    assert.equal(result.suggestion.estimateMinutes, 45);
    assert.equal(result.suggestion.energy, "High");
    assert.equal(result.suggestion.view, "week");
  }
  const utc = await run(request(), async () => ({ data: { ...data, timezone: "Bad/Zone" }, error: null }));
  checkHeaders(utc, 201);
  assert.equal((await utc.json()).suggestion.targetDate, "2026-10-08");
});

test("RPC messages take precedence over SQLSTATE, error details are never echoed, and retry seconds are bounded to positive integers", async () => {
  for (const [message, code, status, error, details, retry] of [
    ["account_inactive", "23505", 403, "account_inactive"], ["private", "42501", 500, "capture_failed"],
    ["insufficient_scope", "42501", 403, "insufficient_scope"], ["private", "PGRST202", 503, "not_configured"],
    ["idempotency_conflict", "", 409, "idempotency_conflict"], ["private", "23505", 500, "capture_failed"],
    ["rate_limited", "54000", 429, "rate_limited", "17", "17"],
    ["daily_limit_exceeded", "54000", 429, "daily_limit_exceeded", "85291", "85291"],
    ["private", "54000", 429, "rate_limited", "0", "60"], ["private", "54000", 429, "rate_limited", "12secret", "60"],
    ["invalid_dedupe_key", "22023", 400, "invalid_dedupe_key"], ["private", "22023", 400, "invalid_body"],
    ["private", "unexpected", 500, "capture_failed"],
  ] as const) {
    const response = await run(request(), async () => ({ data: null, error: { message, code, details } }));
    checkHeaders(response, status);
    assert.deepEqual(await response.json(), { error });
    assert.equal(response.headers.get("Retry-After"), retry ?? null);
  }
});

test("configuration errors, unavailable RPCs, malformed results and ambiguous timeouts are sanitized", async () => {
  const unavailable = await handleCaptureRequest(request(), { getClient() { throw new Error("private"); } });
  checkHeaders(unavailable, 503);
  assert.deepEqual(await unavailable.json(), { error: "not_configured" });
  for (const response of [
    await run(request(), async () => { throw new Error("private"); }),
    ...await Promise.all([null, {}, { ...data, status: "bad" }, { ...data, rateLimit: {} },
      { ...data, item: { ...data.item, createdAt: "bad" } }].map((value) => run(request(), async () => ({ data: value, error: null })))),
  ]) {
    checkHeaders(response, 500);
    assert.deepEqual(await response.json(), { error: "capture_failed" });
  }
  const timeout = await handleCaptureRequest(request(), { getClient: () => ({ rpc: () => new Promise(() => {}) }), timeoutMs: 5 });
  checkHeaders(timeout, 504);
  const result = await timeout.json();
  assert.equal(result.error, "capture_timeout");
  assert.match(result.message, /same Idempotency-Key/);
  assert.doesNotMatch(result.message, /nothing was saved/i);
});

test("routing preserves smart intent, money, quantities, links, and local calendar dates", () => {
  const suggest = (input: string) => suggestInboxRouting(input, capturedAt, "UTC", "EGP");
  assert.equal(safeDateKeyInZone(new Date(capturedAt), "America/Los_Angeles"), "2026-10-06");
  assert.equal(safeDateKeyInZone(capturedAt, "Invalid/Zone"), "2026-10-07");
  assert.match(safeDateKeyInZone("invalid", "UTC"), /^\d{4}-\d{2}-\d{2}$/);
  for (const [input, kind, view] of [
    ["A thought", "inbox", "inbox"], ["Call today", "task", "today"], ["Call #task", "task", "today"],
    ["Call next week", "task", "week"], ["Buy 2 bags of rice", "shopping", "lifestyle"],
    ["Read https://example.org", "learning", "learning"], ["Spent 30 on tea", "expense", "money"], ["Earned $45", "income", "money"],
  ]) {
    assert.equal(suggest(input).kind, kind);
    assert.equal(suggest(input).view, view);
  }
  assert.equal(suggest("Buy 2 bags of rice").quantity, "2 bags");
  assert.equal(suggest("Read https://example.org").url, "https://example.org");
  assert.equal(suggest("Spent 30 on tea").amount, 30);
  assert.equal(suggest("Spent 30 on tea").currency, "EGP");
  assert.equal(suggest("Earned $45").currency, "USD");
  assert.equal(suggest("Call tomorrow").targetDate, "2026-10-08");
  assert.equal(suggest("Buy " + "x".repeat(236)).title.length, 180);
});

test("multiline and long notes stay in Inbox even when their first line has a strong intent", () => {
  for (const input of ["\n \r\n  Buy tea  \nCall tomorrow", "Buy tea\rCall tomorrow", "Buy " + "x".repeat(237)]) {
    assert.deepEqual(suggestInboxRouting(input, capturedAt, "UTC", "EGP"), {
      kind: "inbox", view: "inbox", title: input.startsWith("Buy x") ? input.slice(0, 180) : "Buy tea",
      estimateMinutes: 25, energy: "Medium", targetDate: null, targetDateLabel: null, amount: null,
      currency: "EGP", quantity: "", url: "", chips: [{ id: "intent", label: "Inbox capture", tone: "neutral" }],
    });
  }
});

test("scoped V2 credentials can use Capture and missing scope stays distinct from inactive access", async () => {
  const headers = { Authorization: "Bearer los_ai_" + "a".repeat(43) };
  const accepted = await run(request(undefined, headers), async (_name, params) => {
    assert.equal(params.p_token_hash, createHash("sha256").update(headers.Authorization.slice(7)).digest("hex"));
    return { data, error: null };
  });
  checkHeaders(accepted, 201);
  const denied = await run(request(undefined, headers), async () =>
    ({ data: null, error: { code: "42501", message: "insufficient_scope" } }));
  checkHeaders(denied, 403);
  assert.deepEqual(await denied.json(), { error: "insufficient_scope" });
});
