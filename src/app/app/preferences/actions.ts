"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAuthenticatedPlannerContext } from "@/lib/planner-data";
import { createAdminAuthClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type PreferencesState = {
  status: "idle" | "success" | "error";
  message: string;
};

export type DeleteAccountState = PreferencesState;

export type CaptureTokenSummary = {
  id: string;
  label: string;
  tokenPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

export type CreateCaptureTokenState = {
  status: "idle" | "success" | "error";
  message: string;
  createdToken?: string;
  createdLabel?: string;
  createdId?: string;
};

// Not exported as a value: a "use server" file may only export async functions.
const AI_SCOPES = [
  "inbox:write", "plan:read", "gtd:read", "gtd:write", "schedule:write", "reflect:read", "reflect:write",
] as const;

export type AiScope = (typeof AI_SCOPES)[number];

export type AiTokenSummary = CaptureTokenSummary & {
  /** Empty when the database could not say what this token may do. */
  scopes: AiScope[];
};

export type AiActivityChange = {
  id: string;
  tokenLabel: string;
  action: string;
  scope: string;
  targetKind: string;
  targetId: string | null;
  summary: string;
  createdAt: string;
};

export type AiActivityReadSummary = { tokenLabel: string; action: string; count: number; lastAt: string };

export type AiActivitySummary = { changes: AiActivityChange[]; readSummary: AiActivityReadSummary[] };

export type CreateAiTokenState = CreateCaptureTokenState & { createdScopes?: AiScope[] };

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

const captureTokenSchema = z.object({
  label: z.string().trim().min(1, "Give this token a short name, like iPhone Shortcut.").max(80, "Keep the token name to 80 characters or fewer."),
});
const captureTokenPattern = /^los_cap_[A-Za-z0-9_-]{43}$/;
const aiTokenSchema = z.object({
  label: z.string().trim().min(1, "Give this connection a short name, like Claude or iPhone Shortcut.").max(80, "Keep the name to 80 characters or fewer."),
  scopes: z.array(z.enum(AI_SCOPES, "Choose permissions from the list and try again."))
    .min(1, "Choose at least one permission.").max(AI_SCOPES.length, "Choose permissions from the list and try again.")
    .refine((scopes) => new Set(scopes).size === scopes.length, "Choose each permission only once."),
});
const connectionTokenPattern = /^los_(?:cap|ai)_[A-Za-z0-9_-]{43}$/;
const testCaptureBody = "Test capture from LIFE OS preferences — safe to let go";

function sha256Hex(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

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

export async function createCaptureToken(
  _state: CreateCaptureTokenState,
  formData: FormData,
): Promise<CreateCaptureTokenState> {
  const parsed = captureTokenSchema.safeParse({ label: formData.get("label") });
  if (!parsed.success) {
    return { status: "error", message: parsed.error.issues[0]?.message ?? "Check the token name and try again." };
  }

  try {
    const { supabase } = await getAuthenticatedPlannerContext();
    // The plaintext is returned to its owner once. Only the prefix and hash leave this function otherwise.
    const token = `los_cap_${randomBytes(32).toString("base64url")}`;
    const { data, error } = await supabase.rpc("create_capture_token", {
      p_label: parsed.data.label,
      p_token_prefix: token.slice(0, 16),
      p_token_hash: sha256Hex(token),
    });
    if (error?.message?.includes("token_limit_reached") || error?.code === "54000") {
      return { status: "error", message: "You can keep up to 10 active capture tokens. Revoke an unused one first." };
    }
    if (error) return { status: "error", message: "The token could not be created yet. Please try again." };

    const createdId: string | undefined = Array.isArray(data) ? data[0]?.id : data?.id;
    revalidatePath("/app/preferences");
    return {
      status: "success",
      message: "Capture token created. Copy it now—you will not see it again.",
      createdToken: token,
      createdLabel: parsed.data.label,
      createdId,
    };
  } catch {
    return { status: "error", message: "The connection was interrupted. Check your token list, then try again." };
  }
}

type RpcError = { code?: string; message?: string } | null;

function isMissingFunction(error: RpcError, name: string) {
  return Boolean(error && (error.code === "PGRST202" || error.code === "42883" || error.message?.includes(name)));
}

export async function createAiToken(
  _state: CreateAiTokenState,
  formData: FormData,
): Promise<CreateAiTokenState> {
  const parsed = aiTokenSchema.safeParse({ label: formData.get("label"), scopes: formData.getAll("scopes") });
  if (!parsed.success) {
    return { status: "error", message: parsed.error.issues[0]?.message ?? "Check the name and permissions, then try again." };
  }
  const { label, scopes } = parsed.data;
  const inboxOnly = scopes.length === 1 && scopes[0] === "inbox:write";

  try {
    const { supabase } = await getAuthenticatedPlannerContext();
    // The plaintext is returned to its owner once. Only the prefix and hash leave this function otherwise.
    const token = `${inboxOnly ? "los_cap_" : "los_ai_"}${randomBytes(32).toString("base64url")}`;
    const credentials = { p_label: label, p_token_prefix: token.slice(0, 16), p_token_hash: sha256Hex(token) };
    let { data, error } = await supabase.rpc("create_ai_token", { ...credentials, p_scopes: scopes });
    // The original function still mints Inbox-only tokens, both before the AI migration and
    // if create_ai_token accepts only the los_ai_ format (22023).
    if (inboxOnly && (isMissingFunction(error, "create_ai_token") || error?.code === "22023")) {
      ({ data, error } = await supabase.rpc("create_capture_token", credentials));
    }
    if (error?.message?.includes("token_limit_reached") || error?.code === "54000") {
      return { status: "error", message: "You can keep up to 10 active connections. Revoke an unused one first." };
    }
    if (isMissingFunction(error, "create_ai_token")) {
      return { status: "error", message: "Wider permissions are not available on this server yet. An Inbox only connection works today." };
    }
    if (error) return { status: "error", message: "The connection could not be created yet. Please try again." };

    const createdId: string | undefined = Array.isArray(data) ? data[0]?.id : data?.id;
    revalidatePath("/app/preferences");
    return {
      status: "success",
      message: "Connection created. Copy its token now—you will not see it again.",
      createdToken: token,
      createdLabel: label,
      createdScopes: scopes,
      createdId,
    };
  } catch {
    return { status: "error", message: "The request was interrupted. Check your connection list, then try again." };
  }
}

export async function revokeCaptureToken(tokenId: string): Promise<{ ok: boolean; message: string }> {
  const parsed = z.uuid().safeParse(tokenId);
  if (!parsed.success) return { ok: false, message: "That token could not be found. Refresh the page and try again." };

  try {
    const { supabase } = await getAuthenticatedPlannerContext();
    const { error } = await supabase.rpc("revoke_capture_token", { p_id: parsed.data });
    if (error?.message?.includes("token_not_found")) {
      return { ok: false, message: "That token is already revoked or no longer exists. Refresh the page to see the latest list." };
    }
    if (error) return { ok: false, message: "The token could not be revoked, so it may still work. Please try again." };

    revalidatePath("/app/preferences");
    return { ok: true, message: "Token revoked. Requests using it will be rejected immediately." };
  } catch {
    return { ok: false, message: "The connection was interrupted, so the token may still work. Please try again." };
  }
}

export async function sendTestCapture(token: string): Promise<{ ok: boolean; message: string }> {
  if (typeof token !== "string" || !captureTokenPattern.test(token)) {
    return { ok: false, message: "That does not look like a complete capture token." };
  }

  try {
    await getAuthenticatedPlannerContext();
  } catch {
    return { ok: false, message: "Your session could not be confirmed. Sign in again, then retry the test." };
  }

  let admin: ReturnType<typeof createAdminAuthClient>;
  try {
    admin = createAdminAuthClient();
  } catch {
    return { ok: false, message: "The Capture API is not configured on this server yet. Your token is saved and will work once it is." };
  }

  try {
    const { error } = await admin.rpc("capture_inbox_item_for_token", {
      p_token_hash: sha256Hex(token),
      p_body: testCaptureBody,
      p_body_hash: sha256Hex(testCaptureBody),
      p_dedupe_key_hash: null,
    });
    if (error) {
      const reason = error.message ?? "";
      if (reason.includes("invalid_token") || error.code === "28000") {
        return { ok: false, message: "This token has been revoked. Create a new one to keep capturing." };
      }
      if (reason.includes("daily_limit_exceeded")) {
        return { ok: false, message: "Today's capture limit has been reached. Try again tomorrow." };
      }
      if (reason.includes("rate_limited") || error.code === "54000") {
        return { ok: false, message: "Too many captures in a short time. Wait a minute, then try again." };
      }
      return { ok: false, message: "The test capture could not be delivered. Please try again." };
    }

    revalidatePath("/app");
    return { ok: true, message: "Test capture delivered to your Inbox." };
  } catch {
    return { ok: false, message: "The connection was interrupted. Check your Inbox before sending another test." };
  }
}

/** Read-only: confirms a token works and what it may do, without writing to the planner. */
export async function testAiConnection(token: string): Promise<{ ok: boolean; message: string }> {
  if (typeof token !== "string" || !connectionTokenPattern.test(token)) {
    return { ok: false, message: "That does not look like a complete LIFE OS token." };
  }

  try {
    await getAuthenticatedPlannerContext();
  } catch {
    return { ok: false, message: "Your session could not be confirmed. Sign in again, then retry the test." };
  }

  let admin: ReturnType<typeof createAdminAuthClient>;
  try {
    admin = createAdminAuthClient();
  } catch {
    return { ok: false, message: "Connections are not configured on this server yet. Your token is saved and will work once they are." };
  }

  try {
    const { data, error } = await admin.rpc("ai_describe_token", { p_token_hash: sha256Hex(token) });
    if (error) {
      const reason = error.message ?? "";
      if (reason.includes("invalid_token") || error.code === "28000") {
        return { ok: false, message: "This token has been revoked. Create a new connection to continue." };
      }
      if (reason.includes("account_inactive") || error.code === "42501") {
        return { ok: false, message: "This account is not active right now, so its connections are paused." };
      }
      if (reason.includes("rate_limited") || error.code === "54000") {
        return { ok: false, message: "Too many requests in a short time. Wait a minute, then try again." };
      }
      if (isMissingFunction(error, "ai_describe_token")) {
        return { ok: false, message: "The connection test is not available on this server yet. Your token is saved." };
      }
      return { ok: false, message: "The connection could not be checked. Please try again." };
    }

    const details = z.object({
      label: z.string(), scopes: z.array(z.string()), timezone: z.string(), today: z.string(),
    }).safeParse(data);
    if (!details.success) return { ok: false, message: "The connection could not be checked. Please try again." };
    const { label, scopes, timezone, today } = details.data;
    return {
      ok: true,
      message: `Connected to “${label}” — ${scopes.length} ${scopes.length === 1 ? "permission" : "permissions"} active (${today}, ${timezone}).`,
    };
  } catch {
    return { ok: false, message: "The request was interrupted. Nothing was changed—please try again." };
  }
}
