"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAuthenticatedPlannerContext } from "@/lib/planner-data";
import { createClient } from "@/lib/supabase/server";

export type PreferencesState = {
  status: "idle" | "success" | "error";
  message: string;
};

export type DeleteAccountState = PreferencesState;

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const preferencesSchema = z.object({
  displayName: z.string().trim().min(1, "Tell us what you would like to be called.").max(80),
  timezone: z.string().trim().min(1).max(80),
  dailyCapacityMinutes: z.coerce.number().int().min(30).max(1440),
  weekStartsOn: z.coerce.number().int().min(0).max(6),
  guidedMode: z.boolean(),
  reducedMotion: z.boolean(),
  emailOptIn: z.boolean(),
  reminderFrequency: z.enum(["daily", "weekly"]),
  reminderTime: z.string().regex(timePattern),
  quietHoursStart: z.string(),
  quietHoursEnd: z.string(),
}).superRefine((value, context) => {
  const quietStartPresent = value.quietHoursStart.length > 0;
  const quietEndPresent = value.quietHoursEnd.length > 0;
  if (quietStartPresent !== quietEndPresent) {
    context.addIssue({ code: "custom", message: "Choose both quiet-hour times, or clear both.", path: ["quietHoursStart"] });
  }
  if (quietStartPresent && !timePattern.test(value.quietHoursStart)) {
    context.addIssue({ code: "custom", message: "Choose a valid quiet-hours start time.", path: ["quietHoursStart"] });
  }
  if (quietEndPresent && !timePattern.test(value.quietHoursEnd)) {
    context.addIssue({ code: "custom", message: "Choose a valid quiet-hours end time.", path: ["quietHoursEnd"] });
  }
});

const deleteAccountSchema = z.object({
  email: z.email().trim().toLowerCase(),
  phrase: z.literal("DELETE MY LIFE OS DATA"),
  acknowledged: z.literal("on"),
});

export async function savePreferences(_state: PreferencesState, formData: FormData): Promise<PreferencesState> {
  const parsed = preferencesSchema.safeParse({
    displayName: formData.get("displayName"),
    timezone: formData.get("timezone"),
    dailyCapacityMinutes: formData.get("dailyCapacityMinutes"),
    weekStartsOn: formData.get("weekStartsOn"),
    guidedMode: formData.get("guidedMode") === "on",
    reducedMotion: formData.get("reducedMotion") === "on",
    emailOptIn: formData.get("emailOptIn") === "on",
    reminderFrequency: formData.get("reminderFrequency"),
    reminderTime: formData.get("reminderTime"),
    quietHoursStart: formData.get("quietHoursStart") ?? "",
    quietHoursEnd: formData.get("quietHoursEnd") ?? "",
  });

  if (!parsed.success) {
    return { status: "error", message: parsed.error.issues[0]?.message ?? "Check your choices and try again." };
  }

  try {
    new Intl.DateTimeFormat("en", { timeZone: parsed.data.timezone }).format();
  } catch {
    return { status: "error", message: "Choose a valid timezone and try again." };
  }

  try {
    const { supabase } = await getAuthenticatedPlannerContext();
    const { error } = await supabase.rpc("save_preferences", {
      p_display_name: parsed.data.displayName,
      p_timezone: parsed.data.timezone,
      p_daily_capacity_minutes: parsed.data.dailyCapacityMinutes,
      p_week_starts_on: parsed.data.weekStartsOn,
      p_guided_mode: parsed.data.guidedMode,
      p_reduced_motion: parsed.data.reducedMotion,
      p_email_attention_digest_enabled: parsed.data.emailOptIn,
      p_email_attention_digest_frequency: parsed.data.reminderFrequency,
      p_email_attention_digest_send_time: parsed.data.reminderTime,
      p_quiet_hours_start: parsed.data.quietHoursStart || null,
      p_quiet_hours_end: parsed.data.quietHoursEnd || null,
    });
    if (error) return { status: "error", message: "Your preferences could not be saved yet. Please try again." };

    revalidatePath("/app");
    revalidatePath("/app/preferences");
    return {
      status: "success",
      message: parsed.data.emailOptIn
        ? "Preferences saved. Your email consent is recorded; delivery will begin only after the reminder service is activated."
        : "Preferences saved. Email reminders are off.",
    };
  } catch {
    return { status: "error", message: "The connection was interrupted. Nothing was changed—please try again." };
  }
}

export async function deleteOwnAccount(
  _state: DeleteAccountState,
  formData: FormData,
): Promise<DeleteAccountState> {
  const parsed = deleteAccountSchema.safeParse({
    email: formData.get("email"),
    phrase: formData.get("phrase"),
    acknowledged: formData.get("acknowledged"),
  });
  if (!parsed.success) {
    return { status: "error", message: "Enter your account email, type the exact confirmation phrase, and acknowledge that deletion is permanent." };
  }

  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  const accountEmail = userData.user?.email?.trim().toLowerCase();
  if (userError || !userData.user || !accountEmail) {
    return { status: "error", message: "Your identity could not be verified. Sign in again before deleting your account." };
  }
  if (parsed.data.email !== accountEmail) {
    return { status: "error", message: "The email does not match the signed-in account." };
  }

  const { error } = await supabase.rpc("delete_own_account");
  if (error) {
    return { status: "error", message: "Your account was not deleted. Please contact support if the problem continues." };
  }

  await supabase.auth.signOut().catch(() => undefined);
  redirect("/?account=deleted");
}
