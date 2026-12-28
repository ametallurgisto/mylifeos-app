export function buildAdminInvitationOptions(siteUrl: string) {
  return { redirectTo: `${siteUrl.replace(/\/$/, "")}/auth/callback?next=/app` };
}

export type InvitationOperation = "invite" | "resend";

export function invitationDirectoryRefreshPath(operation: InvitationOperation) {
  return operation === "invite" ? "/admin/access" : null;
}

export function invitationErrorMessage(error: { code?: string; message?: string }) {
  const message = error.message?.toLowerCase() ?? "";
  if (message.includes("secret key") || message.includes("not configured")) {
    return "Invitation delivery is not configured. Contact the LIFE OS owner.";
  }
  if (error.code === "over_email_send_rate_limit" || message.includes("rate limit")) {
    return "Email sending is temporarily limited. Wait a few minutes, then resend.";
  }
  if (error.code === "email_exists" || message.includes("already exists") || message.includes("already registered")) {
    return "This email already has an account. Restore or resume its access instead.";
  }
  return "The invitation email could not be delivered. Check the email service and try again.";
}
