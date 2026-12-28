import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PlannerPreferences, ReminderFrequency } from "@/domain/preferences";

type ProfilePreferences = {
  display_name: string | null;
  timezone: string | null;
};

type PreferencesRow = {
  daily_capacity_minutes: number | null;
  week_starts_on: number | null;
  guided_mode: boolean | null;
  reduced_motion: boolean | null;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
};

type NotificationRuleRow = {
  enabled: boolean;
  schedule: unknown;
  consented_at: string | null;
  archived_at: string | null;
};

function timeValue(value: unknown, fallback: string) {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.slice(0, 5))
    ? value.slice(0, 5)
    : fallback;
}

function parseSchedule(schedule: unknown): { frequency: ReminderFrequency; time: string } {
  if (!schedule || typeof schedule !== "object" || Array.isArray(schedule)) {
    return { frequency: "daily", time: "09:00" };
  }
  const value = schedule as Record<string, unknown>;
  return {
    frequency: value.frequency === "weekly" ? "weekly" : "daily",
    time: timeValue(value.send_time, "09:00"),
  };
}

export async function loadPlannerPreferences(
  supabase: SupabaseClient,
  accountId: string,
  profile: ProfilePreferences,
): Promise<PlannerPreferences> {
  const [preferencesResult, ruleResult] = await Promise.all([
    supabase
      .from("preferences")
      .select("daily_capacity_minutes,week_starts_on,guided_mode,reduced_motion,quiet_hours_start,quiet_hours_end")
      .eq("account_id", accountId)
      .single(),
    supabase
      .from("notification_rules")
      .select("enabled,schedule,consented_at,archived_at")
      .eq("account_id", accountId)
      .eq("channel", "email")
      .eq("event_type", "attention_digest")
      .maybeSingle(),
  ]);

  if (preferencesResult.error) throw new Error("Your preferences could not be loaded.");
  if (ruleResult.error) throw new Error("Your reminder choices could not be loaded.");

  const preferences = preferencesResult.data as PreferencesRow;
  const rule = ruleResult.data as NotificationRuleRow | null;
  const schedule = parseSchedule(rule?.schedule);

  return {
    displayName: profile.display_name?.trim() || "Planner",
    timezone: profile.timezone || "UTC",
    dailyCapacityMinutes: Number(preferences.daily_capacity_minutes ?? 360),
    weekStartsOn: Number(preferences.week_starts_on ?? 1),
    guidedMode: preferences.guided_mode ?? true,
    reducedMotion: preferences.reduced_motion ?? false,
    emailOptIn: Boolean(rule?.enabled && rule.consented_at && !rule.archived_at),
    reminderFrequency: schedule.frequency,
    reminderTime: schedule.time,
    quietHoursStart: timeValue(preferences.quiet_hours_start, "20:00"),
    quietHoursEnd: timeValue(preferences.quiet_hours_end, "08:00"),
  };
}
