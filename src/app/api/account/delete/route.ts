import { z } from "zod";
import { executeAccountDeletion } from "../../../../lib/account-delete-core.ts";
import { resolveAuthenticatedSupabaseClient } from "../../../../lib/supabase/bearer.ts";

const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const deletion = z.object({
  confirm: z.literal("DELETE MY LIFE OS DATA"),
  appleAuthorizationCode: z.string().trim().min(1).max(2048).optional(),
  platform: z.enum(["ios", "web"]).optional(),
});

export function GET() {
  return Response.json({ error: "method_not_allowed" }, { status: 405, headers: { ...headers, Allow: "POST" } });
}

function errorResponse(status: number, error: string) {
  return Response.json({ error }, { status, headers });
}

export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return errorResponse(415, "unsupported_media_type");
  }
  const reader = request.body?.getReader();
  if (!reader) return errorResponse(400, "invalid_request");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  let body: unknown;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16 * 1024) {
        void reader.cancel().catch(() => {});
        return errorResponse(413, "payload_too_large");
      }
      text += decoder.decode(value, { stream: true });
    }
    body = JSON.parse(text + decoder.decode());
  } catch {
    return errorResponse(400, "invalid_request");
  } finally {
    reader.releaseLock();
  }

  const parsed = deletion.safeParse(body);
  if (!parsed.success) return errorResponse(400, "invalid_request");
  const auth = await resolveAuthenticatedSupabaseClient(request);
  if (!auth) return errorResponse(401, "Authentication required.");
  const result = await executeAccountDeletion({
    ...auth,
    platform: parsed.data.platform ?? (request.headers.has("authorization") ? "ios" : "web"),
    appleAuthorizationCode: parsed.data.appleAuthorizationCode,
  });
  return Response.json(result, { status: result.status, headers });
}
