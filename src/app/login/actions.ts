"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getSiteUrl } from "@/lib/site-url";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { isPublicRegistrationEnabled } from "@/lib/registration";
import { isCaptchaRequired } from "@/lib/captcha";

export type AuthActionState = {
  status: "idle" | "success" | "error";
  message: string;
  attempt?: number;
};

const emailSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(254),
  displayName: z.string().trim().max(80).optional(),
  captchaToken: z.string().trim().max(2048).optional(),
});

export async function sendMagicLink(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const attempt = (_previousState.attempt ?? 0) + 1;
  if (!isSupabaseConfigured()) {
    return { status: "error", message: "Cloud authentication is not connected yet.", attempt };
  }

  const registrationOpen = isPublicRegistrationEnabled();
  const neutralMessage = "If this email has access, a secure sign-in link will arrive shortly. If it does not, wait a minute and try again.";
  if (String(formData.get("website") ?? "").trim()) {
    return { status: "success", message: neutralMessage, attempt };
  }

  const parsed = emailSchema.safeParse({
    email: formData.get("email"),
    displayName: formData.get("displayName") || undefined,
    captchaToken: formData.get("captchaToken") || undefined,
  });

  if (!parsed.success) {
    return { status: "error", message: parsed.error.issues[0]?.message ?? "Check the form and try again.", attempt };
  }

  if (isCaptchaRequired() && !parsed.data.captchaToken) {
    return { status: "error", message: "Complete the security check and try again.", attempt };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: {
      shouldCreateUser: registrationOpen,
      emailRedirectTo: `${getSiteUrl()}/auth/callback?next=/app`,
      data: parsed.data.displayName ? { display_name: parsed.data.displayName } : undefined,
      captchaToken: parsed.data.captchaToken,
    },
  });

  if (error) {
    if (!registrationOpen) return { status: "success", message: neutralMessage, attempt };
    return { status: "error", message: "We could not send the sign-in link. Please wait a moment and try again.", attempt };
  }

  return { status: "success", message: registrationOpen ? "Check your email for a secure sign-in link. It may take a minute to arrive." : neutralMessage, attempt };
}

export async function signInWithGoogle() {
  if (!isSupabaseConfigured()) redirect("/login?error=not-configured");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${getSiteUrl()}/auth/callback?next=/app` },
  });

  if (error || !data.url) redirect("/login?error=oauth");
  redirect(data.url);
}

export async function signInWithApple() {
  if (!isSupabaseConfigured()) redirect("/login?error=not-configured");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "apple",
    options: { redirectTo: `${getSiteUrl()}/auth/callback?next=/app` },
  });

  if (error || !data.url) redirect("/login?error=oauth");
  redirect(data.url);
}

export async function signOut() {
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  redirect("/login");
}
