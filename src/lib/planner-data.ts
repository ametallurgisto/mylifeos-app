import "server-only";

import { redirect } from "next/navigation";
import { SupabasePlannerRepository } from "@/repositories/supabase-planner-repository";
import { createClient } from "@/lib/supabase/server";

export async function getAuthenticatedPlannerContext() {
  const supabase = await createClient();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (claimsError || typeof userId !== "string") redirect("/login");

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("account_id,display_name,timezone,locale,onboarding_completed_at")
    .eq("user_id", userId)
    .single();

  if (profileError || !profile) throw new Error("Your planner profile could not be loaded.");

  const repository = new SupabasePlannerRepository(supabase, {
    accountId: profile.account_id,
    userName: profile.display_name || "there",
    timezone: profile.timezone || "UTC",
    locale: profile.locale || "en",
  });

  return { supabase, userId, accountId: profile.account_id, profile, repository };
}
