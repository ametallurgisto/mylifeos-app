import { NextResponse } from "next/server";
import { getSupabaseConfig } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";

export async function GET() {
  const checkedAt = new Date().toISOString();
  const config = getSupabaseConfig();
  if (!config) {
    return NextResponse.json({ status: "unhealthy", database: "not_configured", checkedAt }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  let reachable = false;
  try {
    const response = await fetch(`${config.url}/auth/v1/health`, {
      headers: { apikey: config.publishableKey },
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    reachable = response.ok;
  } catch {
    reachable = false;
  }
  if (!reachable) {
    return NextResponse.json({ status: "unhealthy", database: "unreachable", checkedAt }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json({ status: "ok", database: "reachable", checkedAt }, { headers: { "Cache-Control": "no-store" } });
}
