import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { getSupabaseConfig } from "./config";

export async function updateSession(request: NextRequest) {
  const config = getSupabaseConfig();
  if (!config) return { response: NextResponse.next({ request }), authenticated: false, accessStatus: "signed_out", isAdmin: false };

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data, error } = await supabase.auth.getClaims();
  const authenticated = !error && Boolean(data?.claims?.sub);
  if (!authenticated) return { response, authenticated: false, accessStatus: "signed_out", isAdmin: false };

  const { data: accessData, error: accessError } = await supabase.rpc("get_my_access_context");
  const access = accessData as { status?: unknown; isAdmin?: unknown } | null;
  return {
    response,
    authenticated: true,
    accessStatus: accessError || typeof access?.status !== "string" ? "revoked" : access.status,
    isAdmin: access?.isAdmin === true,
  };
}
