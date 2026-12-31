import { createHash } from "node:crypto";
import { z } from "zod";
import { inboxFallback, suggestInboxRouting, type CaptureSuggestion } from "../domain/smart-capture.ts";
import { AI_BEARER_PATTERN } from "../domain/ai-scopes.ts";
import { readJson, MAX_PAYLOAD_BYTES } from "./ai-api-core.ts";

export const CAPTURE_TOKEN_PATTERN = AI_BEARER_PATTERN;
export const MAX_CAPTURE_BODY_CHARS = 10_000;
export const MAX_CAPTURE_PAYLOAD_BYTES = MAX_PAYLOAD_BYTES;

type RpcError = { message?: string; code?: string; details?: string | null };
type RpcResult = { data: unknown; error: RpcError | null };
export type CaptureRpcClient = {
  rpc(name: "capture_inbox_item_for_token", args: {
    p_token_hash: string;
    p_body: string;
    p_body_hash: string;
    p_dedupe_key_hash: string | null;
  }): PromiseLike<RpcResult>;
};

const payloadSchema = z.strictObject({ text: z.string(), dedupeKey: z.string().optional() });
const timestamp = z.iso.datetime({ offset: true });
const captureSchema = z.object({
  item: z.object({
    id: z.string().min(1), body: z.string().min(1), kind: z.literal("capture"), source: z.literal("api"),
    sourceLabel: z.string().min(1), createdAt: timestamp, version: z.int().positive(),
  }),
  status: z.enum(["in_inbox", "processed", "released"]),
  duplicate: z.boolean(),
  timezone: z.string(),
  currency: z.string().min(1),
  rateLimit: z.object({
    limit: z.literal(60), remaining: z.int().min(0).max(60), resetAt: timestamp,
    dailyLimit: z.literal(500), dailyRemaining: z.int().min(0).max(500),
  }),
});

function respond(status: number, body: unknown, headers: Record<string, string> = {}) {
  return Response.json(body, {
    status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
  });
}

function invalidToken() {
  return respond(401, { error: "invalid_token" }, { "WWW-Authenticate": 'Bearer realm="life-os-capture"' });
}

function rpcFailure(error: RpcError) {
  for (const reason of [error.message, error.code]) {
    switch (reason) {
      case "invalid_token":
      case "28000":
        return invalidToken();
      case "account_inactive":
      case "insufficient_scope":
        return respond(403, { error: reason });
      case "idempotency_conflict":
        return respond(409, { error: "idempotency_conflict" });
      case "daily_limit_exceeded":
      case "rate_limited":
      case "54000": {
        const detail = error.details?.trim() ?? "";
        const seconds = /^[1-9]\d*$/.test(detail) && Number.isSafeInteger(Number(detail)) ? detail : "60";
        return respond(429, { error: reason === "daily_limit_exceeded" ? reason : "rate_limited" }, { "Retry-After": seconds });
      }
      case "invalid_dedupe_key":
      case "invalid_body":
      case "22023":
        return respond(400, { error: reason === "invalid_dedupe_key" ? reason : "invalid_body" });
    }
  }
  if (error.code === "PGRST202" || error.code === "42883") return respond(503, { error: "not_configured" });
  return respond(500, { error: "capture_failed" });
}

async function readPayload(request: Request) {
  const payload = await readJson(request);
  if (!payload.ok) return respond(payload.status, { error: payload.error });
  const parsed = payloadSchema.safeParse(payload.data);
  if (!parsed.success) {
    const badKey = parsed.error.issues.some((issue) => issue.path[0] === "dedupeKey");
    return respond(400, { error: badKey ? "invalid_dedupe_key" : "invalid_body" });
  }
  return parsed.data;
}

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

// Count Unicode characters like PostgreSQL char_length and reject unpaired surrogates.
function validText(value: string, min: number, max: number) {
  const length = Array.from(value).length;
  return length >= min && length <= max && !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value);
}

export async function handleCaptureRequest(
  request: Request, deps: { getClient: () => CaptureRpcClient; timeoutMs?: number },
): Promise<Response> {
  const token = CAPTURE_TOKEN_PATTERN.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!token) return invalidToken();
  const media = request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
  const encoding = request.headers.get("Content-Encoding")?.trim().toLowerCase();
  if (media !== "application/json" || (encoding !== undefined && encoding !== "identity")) {
    return respond(415, { error: "unsupported_media_type" });
  }

  const payload = await readPayload(request);
  if (payload instanceof Response) return payload;
  const text = payload.text.trim();
  if (!validText(text, 1, MAX_CAPTURE_BODY_CHARS)) return respond(400, { error: "invalid_body" });
  const headerKey = request.headers.get("Idempotency-Key")?.trim();
  const bodyKey = payload.dedupeKey?.trim();
  const key = headerKey ?? bodyKey;
  if ((key !== undefined && !validText(key, 8, 200)) || (bodyKey !== undefined && key !== bodyKey)) {
    return respond(400, { error: "invalid_dedupe_key" });
  }

  let client: CaptureRpcClient;
  try {
    client = deps.getClient();
  } catch {
    return respond(503, { error: "not_configured" });
  }

  let result: RpcResult | null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    result = await Promise.race([
      client.rpc("capture_inbox_item_for_token", {
        p_token_hash: sha256(token), p_body: text, p_body_hash: sha256(text),
        p_dedupe_key_hash: key === undefined ? null : sha256(key),
      }),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), deps.timeoutMs ?? 10_000); }),
    ]);
  } catch {
    return respond(500, { error: "capture_failed" });
  } finally {
    clearTimeout(timer);
  }

  if (result === null) {
    return respond(504, { error: "capture_timeout", message: "Capture may have succeeded. Retry using the same Idempotency-Key." });
  }
  if (result.error) return rpcFailure(result.error);
  const capture = captureSchema.safeParse(result.data);
  if (!capture.success) return respond(500, { error: "capture_failed" });

  const { item, status, duplicate, timezone, currency, rateLimit } = capture.data;
  let suggestion: CaptureSuggestion;
  try {
    suggestion = suggestInboxRouting(item.body, item.createdAt, timezone, currency);
  } catch {
    suggestion = inboxFallback(item.body, currency);
  }
  return respond(duplicate ? 200 : 201, { item, status, suggestion, duplicate, timezone, rateLimit }, {
    "X-RateLimit-Limit": String(rateLimit.limit),
    "X-RateLimit-Remaining": String(rateLimit.remaining),
    "X-RateLimit-Reset": rateLimit.resetAt,
  });
}
