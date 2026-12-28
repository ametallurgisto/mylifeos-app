"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/access-control";
import { getSiteUrl } from "@/lib/site-url";
import { createAdminAuthClient } from "@/lib/supabase/admin";
import {
  buildAdminInvitationOptions,
  invitationDirectoryRefreshPath,
  invitationErrorMessage,
  type InvitationOperation,
} from "@/domain/invitation";

export type AccessActionState = { status: "idle" | "success" | "error"; message: string; attempt?: number };

const emailSchema = z.email("Enter a valid email address.").trim().toLowerCase().max(254);
const statusSchema = z.object({
  grantId: z.uuid(),
  status: z.enum(["active", "paused", "revoked"]),
});

async function assertSameOrigin() {
  const requestHeaders = await headers();
  const origin = requestHeaders.get("origin");
  if (origin && new URL(origin).origin !== getSiteUrl()) throw new Error("Invalid request origin");
}

async function deliverInvitation(email: string) {
  const authClient = createAdminAuthClient();
  return authClient.auth.admin.inviteUserByEmail(email, buildAdminInvitationOptions(getSiteUrl()));
}

async function prepareAndSend(
  emailInput: unknown,
  attempt: number,
  operation: InvitationOperation,
): Promise<AccessActionState> {
  const parsed = emailSchema.safeParse(emailInput);
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Enter a valid email address.", attempt };

  await assertSameOrigin();
  const { supabase } = await requireAdmin();
  try {
    const { data, error } = await supabase.rpc("admin_prepare_invitation", { p_email: parsed.data });
    if (error || !data || typeof data !== "object") {
      const cooldown = error?.message?.includes("one minute");
      return { status: "error", message: cooldown ? "Wait one minute before resending this invitation." : "This invitation could not be prepared. Check the account status and try again.", attempt };
    }

    const grantId = (data as { id?: unknown }).id;
    if (typeof grantId !== "string") return { status: "error", message: "This invitation could not be prepared.", attempt };

    const { error: deliveryError } = await deliverInvitation(parsed.data);
    const { error: auditError } = await supabase.rpc("admin_record_invitation_delivery", {
      p_grant_id: grantId,
      p_succeeded: !deliveryError,
    });
    const refreshPath = invitationDirectoryRefreshPath(operation);
    if (refreshPath) revalidatePath(refreshPath);
    if (auditError) {
      console.error("Invitation delivery audit failed", { operation });
      if (!deliveryError) {
        return {
          status: "error",
          message: "The invitation email was sent, but LIFE OS could not record delivery. Refresh the page before taking another action.",
          attempt,
        };
      }
    }
    if (deliveryError) {
      return { status: "error", message: invitationErrorMessage(deliveryError), attempt };
    }
    return { status: "success", message: `Invitation sent to ${parsed.data}.`, attempt };
  } catch {
    return { status: "error", message: "The invitation could not be sent. Nothing was exposed—please try again.", attempt };
  }
}

export async function inviteUser(previousState: AccessActionState, formData: FormData): Promise<AccessActionState> {
  return prepareAndSend(formData.get("email"), (previousState.attempt ?? 0) + 1, "invite");
}

export async function resendInvitation(previousState: AccessActionState, formData: FormData): Promise<AccessActionState> {
  return prepareAndSend(formData.get("email"), (previousState.attempt ?? 0) + 1, "resend");
}

export async function changeAccessStatus(formData: FormData) {
  const parsed = statusSchema.safeParse({ grantId: formData.get("grantId"), status: formData.get("status") });
  if (!parsed.success) return;
  await assertSameOrigin();
  const { supabase } = await requireAdmin();
  try {
    await supabase.rpc("admin_set_access_status", {
      p_grant_id: parsed.data.grantId,
      p_status: parsed.data.status,
    });
    revalidatePath("/admin/access");
  } catch {
    return;
  }
}
