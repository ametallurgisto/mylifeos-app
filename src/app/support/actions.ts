"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export type SupportState = {
  status: "idle" | "success" | "error";
  message: string;
};

const supportSchema = z.object({
  subject: z.string().trim().min(3, "Add a short subject.").max(120),
  message: z.string().trim().min(10, "Tell us a little more so we can help.").max(5000),
});

export async function submitSupportRequest(
  _state: SupportState,
  formData: FormData,
): Promise<SupportState> {
  const parsed = supportSchema.safeParse({
    subject: formData.get("subject"),
    message: formData.get("message"),
  });
  if (!parsed.success) {
    return { status: "error", message: parsed.error.issues[0]?.message ?? "Check your request and try again." };
  }

  try {
    const supabase = await createClient();
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    if (claimsError || typeof claimsData?.claims?.sub !== "string") {
      return { status: "error", message: "Sign in before sending a private support request." };
    }

    const { error } = await supabase.rpc("submit_support_request", {
      p_subject: parsed.data.subject,
      p_message: parsed.data.message,
    });
    if (error) return { status: "error", message: "Your request could not be sent yet. Please try again." };

    revalidatePath("/support");
    return { status: "success", message: "Request received. We will reply to the email on your LIFE OS account." };
  } catch {
    return { status: "error", message: "The connection was interrupted. Nothing was sent—please try again." };
  }
}
