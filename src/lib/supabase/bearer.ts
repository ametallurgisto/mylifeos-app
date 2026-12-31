import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { getSupabaseConfig, requireSupabaseConfig } from "./config.ts";

export function extractBearerToken(request: Request): string | null {
  return request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/)?.[1] ?? null;
}

export async function resolveAuthenticatedSupabaseClient(request: Request) {
  // An explicit credential always wins, including a malformed or expired one.
  const token = extractBearerToken(request);
  if (request.headers.has("authorization") && !token) return null;
  if (!getSupabaseConfig()) return null;

  if (token) {
    const { url, publishableKey } = requireSupabaseConfig();
    const supabase = createSupabaseClient(url, publishableKey, {
      global: { headers: { Authorization: "Bearer " + token } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await supabase.auth.getUser(token);
    return error || !data.user ? null : { supabase, user: data.user };
  }

  const { createClient } = await import("./server.ts");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  return error || !data.user ? null : { supabase, user: data.user };
}
