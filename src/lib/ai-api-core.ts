import { AI_BEARER_PATTERN, isAiScope, type AiScope } from "../domain/ai-scopes.ts";

export const MAX_PAYLOAD_BYTES = 65_536;
type RpcError = { code?: string; message?: string; details?: string | null };
type Data = Record<string, unknown>;
type Client = { rpc(name: string, args: Data): PromiseLike<{ data: unknown; error: RpcError | null }> };
export type AiDependencies = { getClient: () => Client; timeoutMs?: number };
type Failure = { ok: false; status: number; error: string; message: string; retry?: string };
type Result<T> = { ok: true; data: T } | Failure;
export const failure = (status: number, error: string, message: string, retry?: string): Failure =>
  ({ ok: false, status, error, message, retry });

export function isObject(value: unknown): value is Data {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return Response.json(body, {
    status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
  });
}

export function errorResponse(result: Failure, realm = "life-os-ai") {
  const headers: Record<string, string> = {};
  if (result.status === 401) headers["WWW-Authenticate"] = 'Bearer realm="' + realm + '"';
  if (result.retry) headers["Retry-After"] = result.retry;
  return json(result.status, { error: result.error, message: result.message }, headers);
}

export async function readJson(request: Request): Promise<Result<unknown>> {
  const invalid = failure(400, "invalid_json", "Send a UTF-8 JSON document.");
  const reader = request.body?.getReader();
  if (!reader) return invalid;
  try {
    const bytes = new Uint8Array(MAX_PAYLOAD_BYTES);
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > bytes.length) {
        void reader.cancel().catch(() => {});
        return failure(413, "payload_too_large", "Request exceeds 64 KiB.");
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size));
    return { ok: true, data: JSON.parse(raw) };
  } catch {
    return invalid;
  } finally {
    reader.releaseLock();
  }
}

export function acceptsJson(request: Request) {
  return request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json" &&
    (request.headers.get("content-encoding") ?? "identity").toLowerCase() === "identity";
}

async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
}

export async function tokenHash(request: Request) {
  const token = AI_BEARER_PATTERN.exec(request.headers.get("authorization") ?? "")?.[1];
  return token ? digest(token) : null;
}

export const invalidToken = failure(401, "invalid_token", "A valid bearer token is required.");
export const missingScope = (scope?: string) => failure(403, "insufficient_scope",
  isAiScope(scope) ? "This tool requires " + scope + "." : "This token lacks a required scope.");
const unavailable = failure(503, "not_configured", "The AI service is unavailable.");
const internal = failure(500, "request_failed", "The request could not be completed.");

function rpcError({ message, code, details }: RpcError): Failure {
  const detail = details?.trim() ?? "";
  switch (message) {
    case "invalid_token": return invalidToken;
    case "account_inactive": return failure(403, message, "Account access is inactive.");
    case "insufficient_scope": return missingScope(detail);
    case "idempotency_conflict": return failure(409, message, "This key was used with different input.");
    case "reflection_deleted": return failure(409, message, "Today's reflection was deleted.");
    case "version_conflict": return failure(409, message, "The record changed. Refresh its version before retrying.");
    case "task_not_found": case "inbox_item_not_found": case "event_not_found": case "project_not_found":
      return failure(404, message, "The requested record is unavailable.");
    case "rate_limited": case "daily_limit_exceeded": {
      const retry = /^[1-9]\d{0,4}$/.test(detail) ? detail : "60";
      return failure(429, message, "Retry in " + retry + " seconds.", retry);
    }
    case "outside_bookable_week":
      return failure(400, message, /^\d{4}-\d\d-\d\d\.\.\d{4}-\d\d-\d\d$/.test(detail)
        ? "Choose a start date within " + detail + "." : "Choose a start date in the current week.");
    case "reflection_overflow":
      return failure(400, message, /^(body|win|challenge|lesson|tomorrow|gratitude):\d{1,5}$/.test(detail)
        ? detail.replace(":", " has ") + " characters remaining." : "Reflection field exceeds its limit.");
    case "too_many_tags": return failure(400, message, "A reflection can have up to 12 tags.");
    case "Time block overlaps another commitment":
      return failure(409, "time_block_overlap", "Choose another time or confirm the overlap.");
    case "Move or finish the active block before changing this GTD list":
      return failure(409, "active_task", "Finish the active block or focus session first.");
    case "That local time does not exist because the clock changes there":
    case "That local time happens twice because the clock changes there; choose a nearby time":
      return failure(400, "invalid_local_time", "Choose an unambiguous local time outside the clock change.");
    case "invalid_gtd_item": case "invalid_destination": case "invalid_project": case "invalid_completion":
    case "invalid_time_block": case "invalid_reflection": case "invalid_range": case "invalid_list_parameters":
    case "invalid_body": case "invalid_dedupe_key":
      return failure(400, message, "Check the supplied fields and try again.");
  }
  if (code === "42883" || code === "PGRST202") return unavailable;
  if (code === "28000") return invalidToken;
  if (code === "57014") return timeout;
  return internal;
}

const timeout = failure(504, "request_timeout", "The request timed out. Retry writes with the same Idempotency-Key.");

export async function rpc(deps: AiDependencies, name: string, args: Data): Promise<Result<Data>> {
  let client: Client;
  try { client = deps.getClient(); } catch { return unavailable; }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      client.rpc(name, args),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), deps.timeoutMs ?? 10_000); }),
    ]);
    if (result === null) return timeout;
    if (result.error) return rpcError(result.error);
    return isObject(result.data) ? { ok: true, data: result.data } : internal;
  } catch {
    return internal;
  } finally {
    clearTimeout(timer);
  }
}

// This small schema subset drives both MCP discovery and strict input validation.
type Field = (
  | { type: "string"; enum?: string[]; pattern?: string; minLength?: number; maxLength?: number }
  | { type: "integer"; minimum: number; maximum: number }
  | { type: "boolean" }
  | { type: "array"; items: Field }
) & { description?: string };
const str = (maxLength: number, minLength = 0): Field => ({ type: "string", minLength, maxLength });
const choice = (...values: string[]): Field => ({ type: "string", enum: values });
const int = (minimum: number, maximum: number): Field => ({ type: "integer", minimum, maximum });
const bool: Field = { type: "boolean" };
const id: Field = { type: "string", pattern: "^[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}$" };
const date: Field = { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" };
const localStart: Field = {
  type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}T(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?$",
  description: "Local date and time in the planner owner's timezone, without a UTC offset.",
};
const expectedVersion = int(1, Number.MAX_SAFE_INTEGER);
const idempotencyKey = { ...str(200, 8), description: "Use a unique key per write and reuse it for retries." };
const destinations = ["next_action", "waiting_for", "someday", "reference"];
const gtd = {
  title: str(180, 1), nextAction: str(500), context: choice("office", "home", "computer", "phone", "errands", "meetings", "anywhere"),
  estimateMinutes: int(1, 1440), energyLevel: choice("low", "medium", "high"), projectId: id, delegatedTo: str(180),
  followUpOn: date, reviewOn: date, referenceBody: str(10_000), scheduledFor: date,
};
const block = { localStart, durationMinutes: int(5, 720), blockType: choice("focus", "admin", "personal", "buffer"), allowOverlap: bool };
type Definition = {
  name: string; description: string; scopes: AiScope[]; properties: Record<string, Field>; required: string[];
  receipt?: string[];
};

export const tools: Definition[] = [
  { name: "get_today_briefing", description: "Read today's priorities, capacity, focus, follow-ups and blocks.",
    scopes: ["plan:read"], properties: {}, required: [] },
  { name: "get_schedule", description: "Read the local schedule and bookable week bounds before booking.",
    scopes: ["plan:read"], properties: { range: choice("today", "week") }, required: [] },
  { name: "list_gtd", description: "List GTD records with IDs and versions. Pass nextCursor as cursor for the next page.",
    scopes: ["gtd:read"], properties: { list: choice("all", "inbox", ...destinations, "projects"), limit: int(1, 100), cursor: str(100, 1) }, required: [] },
  { name: "get_reflections", description: "Read recent journal entries, including today.",
    scopes: ["reflect:read"], properties: { days: int(1, 30) }, required: [] },
  { name: "capture_inbox_item", description: "Capture text in the Inbox.",
    scopes: ["inbox:write"], properties: { text: str(10_000, 1) }, required: ["text"], receipt: ["item", "status", "timezone"] },
  { name: "add_gtd_item", description: "Add a GTD item. Waiting For needs delegatedTo. Omit scheduledFor for backlog.",
    scopes: ["gtd:write"], properties: { destination: choice(...destinations), ...gtd }, required: ["destination", "title"],
    receipt: ["id", "destination", "version", "scheduledFor", "inTopThree", "createdAt"] },
  { name: "clarify_inbox_item", description: "Resolve one Inbox item. For a project, supply projectId or projectTitle.",
    scopes: ["gtd:write", "gtd:read"], properties: { inboxId: id, expectedVersion, destination: choice(...destinations, "project", "two_minute"),
      ...gtd, projectTitle: str(180), desiredOutcome: str(500) }, required: ["inboxId", "expectedVersion", "destination"],
    receipt: ["inboxId", "resolvedId", "destination", "scheduledFor", "inTopThree"] },
  { name: "complete_task", description: "Complete or reopen a task.", scopes: ["gtd:write"],
    properties: { taskId: id, expectedVersion, completed: bool }, required: ["taskId", "expectedVersion", "completed"],
    receipt: ["id", "status", "version", "completedAt"] },
  { name: "schedule_task", description: "Schedule an open Next Action. Omit scheduledFor to unschedule.",
    scopes: ["schedule:write"], properties: { taskId: id, expectedVersion, scheduledFor: date }, required: ["taskId", "expectedVersion"],
    receipt: ["id", "scheduledFor", "inTopThree", "version"] },
  { name: "create_time_block", description: "Book a block this week. Supply a title or an open Next Action ID.",
    scopes: ["schedule:write"], properties: { taskId: id, title: str(180), description: str(1000), ...block }, required: ["localStart"],
    receipt: ["id", "startsAt", "endsAt", "blockType", "status", "version"] },
  { name: "update_time_block", description: "Move with localStart or change status with set_status.",
    scopes: ["schedule:write"], properties: { eventId: id, expectedVersion, action: choice("move", "set_status"),
      ...block, status: choice("planned", "completed", "skipped") }, required: ["eventId", "expectedVersion", "action"],
    receipt: ["id", "startsAt", "endsAt", "status", "version"] },
  { name: "append_reflection", description: "Append to today's journal. Existing ratings are preserved and tags are merged.",
    scopes: ["reflect:write"], properties: { body: str(10000), win: str(1000), challenge: str(1000), lesson: str(1500),
      tomorrow: str(1500), gratitude: str(1500), moodRating: int(1, 5), energyRating: int(1, 5), tags: { type: "array", items: str(40, 1) } },
    required: [], receipt: ["id", "entryDate", "mode", "version", "updatedAt", "appendedFields"] },
];

export function schemaFor(tool: Definition, scopes: AiScope[]) {
  const properties = { ...tool.properties };
  const required = [...tool.required];
  if (!scopes.includes("schedule:write")) delete properties.scheduledFor;
  if (tool.receipt) {
    properties.idempotencyKey = idempotencyKey;
    required.push("idempotencyKey");
  }
  return { type: "object", properties, required, additionalProperties: false };
}

function valid(value: unknown, field: Field): boolean {
  switch (field.type) {
    case "integer": return typeof value === "number" && Number.isSafeInteger(value) &&
      value >= field.minimum && value <= field.maximum;
    case "boolean": return typeof value === "boolean";
    case "array": return Array.isArray(value) && value.every((entry) => valid(entry, field.items));
    case "string": {
      if (typeof value !== "string" || value.includes("\0") || /[\uD800-\uDFFF]/u.test(value)) return false;
      if (field.enum) return field.enum.includes(value);
      if (field.pattern && !new RegExp(field.pattern).test(value)) return false;
      if (field === date || field === localStart) {
        const day = value.slice(0, 10);
        const parsed = new Date(day + "T00:00:00Z");
        return !day.startsWith("0000") && Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(day);
      }
      const length = Array.from(value.trim()).length;
      return length >= (field.minLength ?? 0) && length <= (field.maxLength ?? Infinity);
    }
  }
}

const invalid = failure(400, "invalid_parameters", "Check the required fields, types and allowed values.");

export async function callTool(deps: AiDependencies, hash: string, name: string, input: Data, scopes?: AiScope[]): Promise<Result<Data>> {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return failure(400, "unknown_tool", "Unknown tool.");
  if (scopes) {
    const missing = tool.scopes.find((scope) => !scopes.includes(scope));
    if (missing) return missingScope(missing);
    if (Object.hasOwn(input, "scheduledFor") && !scopes.includes("schedule:write")) return missingScope("schedule:write");
  }
  const { idempotencyKey: key, ...values } = input;
  if (tool.receipt && !valid(key, idempotencyKey)) {
    return failure(400, "invalid_dedupe_key", "Supply an Idempotency-Key of 8 to 200 characters.");
  }
  if ((!tool.receipt && Object.hasOwn(input, "idempotencyKey")) ||
      Object.keys(values).some((k) => !Object.hasOwn(tool.properties, k)) ||
      tool.required.some((k) => !Object.hasOwn(values, k))) return invalid;

  // Iterating the schema makes hashing independent of the caller's JSON key order.
  const args: Data = {};
  for (const [k, field] of Object.entries(tool.properties)) {
    if (!Object.hasOwn(values, k)) continue;
    const value = values[k];
    if (k === "scheduledFor" && value === null && !scopes) continue;
    if (!valid(value, field)) return invalid;
    const parameter = "p_" + k.replace(/[A-Z]/g, (letter) => "_" + letter.toLowerCase());
    args[parameter] = typeof value === "string" ? value.trim() :
      Array.isArray(value) ? value.map((tag: string) => tag.trim()) : value;
  }
  if (name === "append_reflection" && !Object.values(args).some((v) => Array.isArray(v) ? v.length : v)) return invalid;
  if (name === "create_time_block" && !args.p_task_id && !args.p_title) return invalid;
  if (name === "update_time_block" && (args.p_action === "move"
    ? !args.p_local_start || args.p_status
    : !args.p_status || args.p_local_start || args.p_duration_minutes || args.p_block_type)) return invalid;
  if (args.p_destination === "waiting_for" && !args.p_delegated_to) return invalid;
  if (args.p_destination === "project" && !args.p_project_id && !args.p_project_title) return invalid;

  let method = "ai_" + name;
  if (tool.receipt) {
    if (name === "capture_inbox_item") {
      method = "capture_inbox_item_for_token";
      args.p_body = args.p_text;
      delete args.p_text;
      args.p_body_hash = await digest(String(args.p_body));
    } else {
      args.p_request_hash = await digest(JSON.stringify(args));
    }
    args.p_dedupe_key_hash = await digest(String(key).trim());
  }
  const result = await rpc(deps, method, { p_token_hash: hash, ...args });
  if (!result.ok || !tool.receipt) return result;
  const keys = [...tool.receipt, "duplicate", "rateLimit"];
  return { ok: true, data: Object.fromEntries(keys.filter((k) => Object.hasOwn(result.data, k)).map((k) => [k, result.data[k]])) };
}

const routes = {
  today: ["get_today_briefing"],
  schedule: ["get_schedule", "schedule_task", "create_time_block", "update_time_block"],
  gtd: ["list_gtd", "add_gtd_item", "clarify_inbox_item", "complete_task"],
  reflection: ["get_reflections", "append_reflection"],
};

export async function handleAiRequest(request: Request, endpoint: keyof typeof routes, deps: AiDependencies) {
  const hash = await tokenHash(request);
  if (!hash) return errorResponse(invalidToken);
  const [read, ...writes] = routes[endpoint];
  let name = read;
  const query = new URL(request.url).searchParams;
  let input: Data;
  if (request.method === "GET") {
    input = Object.fromEntries(query);
    if (Object.keys(input).length !== query.size) return errorResponse(invalid);
    for (const k of query.keys()) {
      if (k === "limit" || k === "days") {
        if (!/^\d+$/.test(String(input[k]))) return errorResponse(invalid);
        input[k] = Number(input[k]);
      }
    }
  } else if (request.method === "POST" && writes.length) {
    if (!acceptsJson(request)) return errorResponse(failure(415, "unsupported_media_type", "Send uncompressed JSON."));
    const parsed = await readJson(request);
    if (!parsed.ok) return errorResponse(parsed);
    if (!isObject(parsed.data) || query.size || Object.hasOwn(parsed.data, "idempotencyKey")) return errorResponse(invalid);
    const { action = endpoint === "reflection" ? "append_reflection" : undefined, ...body } = parsed.data;
    if (typeof action !== "string" || !writes.includes(action)) return errorResponse(invalid);
    name = action;
    // REST uses action for dispatch. The update's nested operation is called blockAction.
    if (name === "update_time_block") {
      body.action = body.blockAction;
      delete body.blockAction;
    }
    input = { ...body, idempotencyKey: request.headers.get("idempotency-key") };
  } else {
    return json(405, { error: "method_not_allowed" }, { Allow: writes.length ? "GET, POST" : "GET" });
  }
  const result = await callTool(deps, hash, name, input);
  return result.ok ? json(200, result.data) : errorResponse(result);
}
