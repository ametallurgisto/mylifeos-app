import "server-only";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type AccessStatus = "signed_out" | "invited" | "active" | "paused" | "revoked";
export type AccessContext = { status: AccessStatus; isAdmin: boolean };

export async function getAccessContext(): Promise<AccessContext> {
  const supabase = await createClient();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  if (claimsError || typeof claimsData?.claims?.sub !== "string") {
    return { status: "signed_out", isAdmin: false };
  }
  const { data, error } = await supabase.rpc("get_my_access_context");
  if (error || !data || typeof data !== "object") return { status: "revoked", isAdmin: false };

  const result = data as { status?: unknown; isAdmin?: unknown };
  const validStatuses: AccessStatus[] = ["signed_out", "invited", "active", "paused", "revoked"];
  return {
    status: validStatuses.includes(result.status as AccessStatus) ? result.status as AccessStatus : "revoked",
    isAdmin: result.isAdmin === true,
  };
}

export async function requireAdmin() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_my_access_context");
  const context = data as { status?: unknown; isAdmin?: unknown } | null;
  if (error || context?.status === "signed_out") redirect("/login");
  if (context?.isAdmin !== true || context.status !== "active") redirect("/app");
  return { supabase };
}
