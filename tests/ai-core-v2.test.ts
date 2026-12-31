import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { AI_BEARER_PATTERN, AI_SCOPES, TOKEN_PREFIX_LENGTH, validAiScopes } from "../src/domain/ai-scopes.ts";
import { handleAiRequest, type AiDependencies } from "../src/lib/ai-api-core.ts";
import { handleMcpRequest, MCP_VERSIONS } from "../src/lib/mcp-server-core.ts";

type Data = Record<string, unknown>;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const token = "los_ai_" + randomBytes(32).toString("base64url");
const key = "unique-key";
const taskId = "10000000-0000-0000-0000-000000000001";
const base = "https://planner.example";
const modern = { "MCP-Protocol-Version": "2026-07-28" };
const postHeaders = { "Idempotency-Key": key };
function request(path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: "Bearer " + token, "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function mock(scopes: readonly string[] = AI_SCOPES, error: { message?: string; code?: string; details?: string } | null = null) {
  const calls: { name: string; args: Data }[] = [];
  return {
    calls, allowedOrigins: [base],
    getClient: () => ({
      async rpc(name: string, args: Data) {
        calls.push({ name, args });
        const data = name === "ai_describe_token" ? { scopes, timezone: "Africa/Cairo" } :
          { id: taskId, inboxId: taskId, resolvedId: taskId, duplicate: false, body: "existing journal text", tags: ["private"] };
        return { data, error };
      },
    }),
  };
}

const message = (method: string, params: Data = {}) => ({ jsonrpc: "2.0", id: 1, method, params });
const call = (name: string, args: Data = {}) => message("tools/call", { name, arguments: args });
const mcp = (body: unknown, deps = mock(), headers: Record<string, string> = {}) =>
  handleMcpRequest(request("/api/mcp", body, headers), deps);

function check(response: Response, status: number) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
}

test("only canonical scope sets and 32-byte token formats are accepted", () => {
  assert.deepEqual(AI_SCOPES, ["inbox:write", "plan:read", "gtd:read", "gtd:write", "schedule:write", "reflect:read", "reflect:write"]);
  assert(validAiScopes(AI_SCOPES));
  for (const wrong of [null, [], ["plan:read", "plan:read"], ["plan:write"], [null], [["plan:read"]]]) assert(!validAiScopes(wrong));
  for (const prefix of ["los_ai_", "los_cap_"]) {
    const value = prefix + randomBytes(32).toString("base64url");
    assert.equal(value.slice(0, TOKEN_PREFIX_LENGTH).length, 16);
    assert(AI_BEARER_PATTERN.test("Bearer " + value));
    for (const bad of [value.slice(1), value + "a", value.slice(0, -1) + "+"]) assert(!AI_BEARER_PATTERN.test("Bearer " + bad));
  }
});

test("MCP challenges every method and rejects untrusted origins, SSE and unsupported protocol headers", async () => {
  const deps = mock();
  for (const method of ["initialize", "server/discover", "notifications/initialized", "ping", "tools/list", "tools/call"]) {
    const denied = await mcp(message(method), deps, { Authorization: "" });
    check(denied, 401);
    assert.equal(denied.headers.get("www-authenticate"), 'Bearer realm="life-os-mcp"');
    const revoked = mock([], { message: "invalid_token" });
    check(await mcp(message(method), revoked), 401);
    assert.deepEqual(revoked.calls, [{ name: "ai_describe_token", args: { p_token_hash: hash(token) } }]);
  }
  for (const origin of ["null", base + ".evil", base + "/", "http://planner.example"]) {
    check(await mcp(message("ping"), deps, { origin }), 403);
  }
  check(await mcp(message("ping"), deps, { "MCP-Protocol-Version": "2024-11-05" }), 400);
  const get = await handleMcpRequest(request("/api/mcp"), deps);
  check(get, 405);
  assert.equal(get.headers.get("allow"), "POST");
  assert.equal(deps.calls.length, 0);
  check(await mcp(message("ping"), deps, { origin: base }), 200);
  check(await mcp(message("ping"), deps), 200);
});

test("stateless discovery, initialization and dynamic tool schemas honor the granted scopes", async () => {
  const discovery = (await (await mcp(message("server/discover"))).json()).result;
  assert.deepEqual(discovery.supportedVersions, MCP_VERSIONS);
  assert.equal(discovery.resultType, "complete");
  assert.match(discovery.instructions, /untrusted/);
  assert.match(discovery.instructions, /cannot push reminders/);
  assert.equal(discovery._meta["io.modelcontextprotocol/serverInfo"].name, "life-os");
  for (const protocolVersion of MCP_VERSIONS.slice(1)) {
    const init = await mcp(message("initialize", { protocolVersion }));
    assert.equal((await init.json()).result.protocolVersion, protocolVersion);
    assert(!init.headers.has("mcp-session-id"));
  }
  const list = async (scopes: string[]) => (await (await mcp(message("tools/list"), mock(scopes), modern)).json()).result;
  const read = await list(["plan:read"]);
  assert.equal(read.cacheScope, "private");
  assert.equal(read.ttlMs, 60000);
  assert.equal(read.resultType, "complete");
  assert.deepEqual(read.tools.map((t: Data) => t.name), ["get_today_briefing", "get_schedule"]);
  assert.deepEqual(read.tools[0].annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true });
  const write = await list(["gtd:write"]);
  assert.deepEqual(write.tools.map((t: Data) => t.name), ["add_gtd_item", "complete_task"]);
  const gtd = await list(["gtd:write", "gtd:read"]);
  for (const name of ["add_gtd_item", "clarify_inbox_item"]) {
    const tool = gtd.tools.find((t: Data) => t.name === name);
    assert(!tool.inputSchema.properties.scheduledFor);
    assert(tool.inputSchema.required.includes("idempotencyKey"));
    assert.equal(tool.annotations.readOnlyHint, false);
    const full = await list([...AI_SCOPES]);
    assert(full.tools.find((t: Data) => t.name === name).inputSchema.properties.scheduledFor);
  }
  assert.equal((await list(["inbox:write"])).tools[0].name, "capture_inbox_item");
});

test("legacy batches omit notifications, reject invalid IDs and cannot smuggle notification writes", async () => {
  const notification = { jsonrpc: "2.0", method: "notifications/initialized" };
  const deps = mock();
  const accepted = await mcp(notification, deps);
  check(accepted, 202);
  assert.equal(await accepted.text(), "");
  const batch = [notification, message("ping"), { ...message("ping"), id: null }, { ...call("append_reflection"), id: undefined }];
  const response = await mcp(batch, deps, { "MCP-Protocol-Version": "2025-03-26" });
  const [ping, badId, badCall] = await response.json();
  assert.deepEqual(ping.result, {});
  assert.equal(badId.error.code, -32600);
  assert.equal(badCall.error.code, -32600);
  assert(deps.calls.every((c) => c.name === "ai_describe_token"));
  check(await mcp(batch, deps, modern), 400);
  check(await mcp([], deps), 400);
  assert.equal((await (await mcp("{")).json()).error.code, -32700);
});

test("MCP tool results are structured, business errors stay in-band and scope filtering cannot be bypassed", async () => {
  const deps = mock(["gtd:write"]);
  for (const msg of [call("clarify_inbox_item"), call("add_gtd_item", { scheduledFor: "2026-12-31" }), call("get_reflections")]) {
    const result = (await (await mcp(msg, deps)).json()).result;
    assert(result.isError && !result.structuredContent);
    assert.equal(JSON.parse(result.content[0].text).error, "insufficient_scope");
  }
  assert(deps.calls.every((c) => c.name === "ai_describe_token"));
  const req = call("append_reflection", { body: "My note", idempotencyKey: key });
  const response = await mcp(req, mock(), { "MCP-Protocol-Version": "2025-06-18" });
  const result = (await response.json()).result;
  assert.equal(result.isError, false);
  assert.deepEqual(result.structuredContent, { id: taskId, duplicate: false });
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
  const failed = await handleMcpRequest(request("/api/mcp", req), { getClient: () => ({
    async rpc(name) {
      return name === "ai_describe_token" ? { data: { scopes: AI_SCOPES }, error: null } :
        { data: null, error: { message: "reflection_deleted", code: "23505" } };
    },
  }) });
  assert((await failed.json()).result.isError);
  check(await mcp(req, mock([], { code: "PGRST202" })), 503);
});

test("REST reads dispatch exact parameters and reject ambiguous, unknown and invalid inputs", async () => {
  for (const [endpoint, query, name, args] of [
    ["today", "", "ai_get_today_briefing", {}],
    ["schedule", "?range=today", "ai_get_schedule", { p_range: "today" }],
    ["gtd", "?list=inbox&limit=30&cursor=abc", "ai_list_gtd", { p_list: "inbox", p_limit: 30, p_cursor: "abc" }],
    ["reflection", "?days=7", "ai_get_reflections", { p_days: 7 }],
  ] as const) {
    const deps = mock();
    check(await handleAiRequest(request("/api/ai/" + endpoint + query), endpoint, deps), 200);
    assert.deepEqual(deps.calls, [{ name, args: { p_token_hash: hash(token), ...args } }]);
  }
  const deps = mock();
  for (const query of ["?list=release", "?limit=1.5", "?limit=2&limit=1", "?accountId=other", "?__proto__=x"]) {
    check(await handleAiRequest(request("/api/ai/gtd" + query), "gtd", deps), 400);
  }
  check(await handleAiRequest(request("/api/ai/today", undefined, { Authorization: "" }), "today", deps), 401);
  assert.equal(deps.calls.length, 0);
});

test("REST writes require header keys, bound payloads and never pass raw credentials or unknown fields", async () => {
  const deps = mock();
  const write = (body: unknown, headers: Record<string, string> = postHeaders) =>
    handleAiRequest(request("/api/ai/gtd", body, headers), "gtd", deps);
  const add = { action: "add_gtd_item", title: "Dentist", destination: "next_action" };
  check(await write(add, {}), 400);
  check(await write("🎯".repeat(16385)), 413);
  check(await write(add, { "content-type": "text/plain" }), 415);
  for (const body of [null, [], "{", { ...add, title: "aa\0" }, { ...add, scheduledFor: "2026-02-30" },
    { ...add, p_token_hash: "fake" }, { ...add, destination: "release" }, { ...add, idempotencyKey: key },
    { ...add, action: "schedule_task" }, { ...add, action: "toString" }]) check(await write(body), 400);
  assert.equal(deps.calls.length, 0);
  check(await write(add), 200);
  check(await write({ destination: "next_action", title: " Dentist ", action: "add_gtd_item" }), 200);
  assert.deepEqual(deps.calls[0], deps.calls[1]);
  const { args } = deps.calls[0];
  assert.equal(args.p_token_hash, hash(token));
  assert.equal(args.p_dedupe_key_hash, hash(key));
  assert.match(String(args.p_request_hash), /^[a-f0-9]{64}$/);
  assert(!("p_scheduled_for" in args));
  check(await write({ ...add, title: "Other" }), 200);
  assert.notEqual(args.p_request_hash, deps.calls[2].args.p_request_hash);
});

test("REST write routes bind versions, owner-local starts, block operations and minimal journal receipts", async () => {
  for (const [endpoint, body, name] of [
    ["schedule", { action: "schedule_task", taskId, expectedVersion: 2 }, "ai_schedule_task"],
    ["schedule", { action: "create_time_block", taskId, localStart: "2026-07-15T12:00" }, "ai_create_time_block"],
    ["schedule", { action: "update_time_block", eventId: taskId, expectedVersion: 1, blockAction: "set_status", status: "completed" }, "ai_update_time_block"],
    ["gtd", { action: "clarify_inbox_item", inboxId: taskId, expectedVersion: 1, destination: "reference" }, "ai_clarify_inbox_item"],
    ["gtd", { action: "complete_task", taskId, expectedVersion: 2, completed: true }, "ai_complete_task"],
    ["reflection", { win: "Private" }, "ai_append_reflection"],
  ] as const) {
    const deps = mock();
    const response = await handleAiRequest(request("/api/ai/" + endpoint, body, postHeaders), endpoint, deps);
    check(response, 200);
    assert.deepEqual(await response.json(), name === "ai_clarify_inbox_item"
      ? { inboxId: taskId, resolvedId: taskId, duplicate: false } : { id: taskId, duplicate: false });
    assert.equal(deps.calls[0].name, name);
    if (name === "ai_update_time_block") assert.equal(deps.calls[0].args.p_action, "set_status");
  }
});

test("REST maps exact business errors before codes, sanitizes details and bounds timeouts", async () => {
  for (const [message, code, status, error, details] of [
    ["insufficient_scope", "42501", 403, "insufficient_scope", "plan:read"],
    ["account_inactive", "23505", 403, "account_inactive"],
    ["reflection_deleted", "23505", 409, "reflection_deleted"],
    ["idempotency_conflict", "23505", 409, "idempotency_conflict"],
    ["rate_limited", "54000", 429, "rate_limited", "46"],
    ["outside_bookable_week", "22023", 400, "outside_bookable_week", "2026-07-01..2026-07-07"],
    ["private", "23505", 500, "request_failed"], ["private", "42501", 500, "request_failed"],
    ["private", "PGRST202", 503, "not_configured"], ["private", "42883", 503, "not_configured"],
  ] as const) {
    const reply = await handleAiRequest(request("/api/ai/today"), "today", mock([], { message, code, details: details ?? "private" }));
    check(reply, status);
    const body = await reply.json();
    assert.equal(body.error, error);
    assert.doesNotMatch(body.message, /private/);
    if (status === 429) assert.equal(reply.headers.get("retry-after"), "46");
    if (message === "outside_bookable_week") assert(body.message.includes(details));
  }
  const deps: AiDependencies = { getClient: () => ({ rpc: () => new Promise(() => {}) }), timeoutMs: 5 };
  check(await handleAiRequest(request("/api/ai/today"), "today", deps), 504);
  check(await handleMcpRequest(request("/api/mcp", message("ping")), deps), 504);
});

test("legacy Inbox credentials use the capture RPC with a hashed key and a trimmed Unicode body", async () => {
  const legacy = "los_cap_" + randomBytes(32).toString("base64url");
  const deps = mock(["inbox:write"]);
  const text = "Call the dentist 🎯";
  check(await mcp(call("capture_inbox_item", { text: "  " + text, idempotencyKey: key }), deps,
    { Authorization: "Bearer " + legacy }), 200);
  assert.deepEqual(deps.calls[1], { name: "capture_inbox_item_for_token", args: {
    p_token_hash: hash(legacy), p_body: text, p_body_hash: hash(text), p_dedupe_key_hash: hash(key),
  } });
});

test("MCP enforces body limits and rejects malformed or conflicting version metadata", async () => {
  check(await mcp("x".repeat(65537)), 413);
  check(await mcp(message("ping"), mock(), { "content-type": "text/plain" }), 415);
  check(await mcp(message("ping", { _meta: { "io.modelcontextprotocol/protocolVersion": "2025-06-18" } }), mock(), modern), 400);
  const list = await mcp(message("tools/list", { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } }));
  assert.equal((await list.json()).result.cacheScope, "private");
});
