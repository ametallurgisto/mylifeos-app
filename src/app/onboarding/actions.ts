"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getAuthenticatedPlannerContext } from "@/lib/planner-data";

export type OnboardingState = { error: string };

const onboardingSchema = z.object({
  displayName: z.string().trim().min(1, "Tell us what you would like to be called.").max(80),
  timezone: z.string().trim().min(1).max(80),
  dailyCapacityMinutes: z.coerce.number().int().min(30).max(1440),
  weekStartsOn: z.coerce.number().int().min(0).max(6),
  guidedMode: z.boolean(),
  reducedMotion: z.boolean(),
});

export async function completeOnboarding(_state: OnboardingState, formData: FormData): Promise<OnboardingState> {
  const parsed = onboardingSchema.safeParse({
    displayName: formData.get("displayName"),
    timezone: formData.get("timezone"),
    dailyCapacityMinutes: formData.get("dailyCapacityMinutes"),
    weekStartsOn: formData.get("weekStartsOn"),
    guidedMode: formData.get("guidedMode") === "on",
    reducedMotion: formData.get("reducedMotion") === "on",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your choices and try again." };

  try {
    new Intl.DateTimeFormat("en", { timeZone: parsed.data.timezone }).format();
    const { supabase } = await getAuthenticatedPlannerContext();
    const { error } = await supabase.rpc("complete_onboarding", {
      p_display_name: parsed.data.displayName,
      p_timezone: parsed.data.timezone,
      p_daily_capacity_minutes: parsed.data.dailyCapacityMinutes,
      p_week_starts_on: parsed.data.weekStartsOn,
      p_guided_mode: parsed.data.guidedMode,
      p_reduced_motion: parsed.data.reducedMotion,
    });
    if (error) return { error: "Your preferences could not be saved yet. Please try again." };
  } catch {
    return { error: "Choose a valid timezone and try again." };
  }
  redirect("/app");
}
