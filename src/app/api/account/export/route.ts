import { NextResponse } from "next/server";
import { buildAccountExport } from "@/lib/account-export";
import { resolveAuthenticatedSupabaseClient } from "@/lib/supabase/bearer";

export const dynamic = "force-dynamic";

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

export async function GET(request: Request) {
  try {
    const auth = await resolveAuthenticatedSupabaseClient(request);
    if (!auth) return errorResponse("Authentication required.", 401);
    const { supabase, user: { id: userId } } = auth;

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("account_id")
      .eq("user_id", userId)
      .single();
    if (profileError || !profile) return errorResponse("Planner account not found.", 404);

    const accountExport = await buildAccountExport(supabase, userId, profile.account_id);
    const date = new Date().toISOString().slice(0, 10);

    return new NextResponse(JSON.stringify(accountExport, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="life-os-export-${date}.json"`,
        "Cache-Control": "private, no-store, max-age=0",
        Pragma: "no-cache",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch {
    return errorResponse("Your export could not be prepared. Nothing was changed—please try again.", 500);
  }
}
