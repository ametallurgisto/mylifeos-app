"use client";

import { useActionState } from "react";
import { inviteUser, resendInvitation, type AccessActionState } from "./actions";

const initialState: AccessActionState = { status: "idle", message: "" };

export function ResendInvitationControl({
  email,
  label = "Resend",
  operation = "resend",
}: {
  email: string;
  label?: string;
  operation?: "invite" | "resend";
}) {
  const invitationAction = operation === "invite" ? inviteUser : resendInvitation;
  const [state, action, pending] = useActionState(invitationAction, initialState);
  return <form action={action} className="resend-invitation-form">
    <input type="hidden" name="email" value={email} />
    <button type="submit" disabled={pending}>{pending ? "Sending…" : label}</button>
    {state.message && <span className={`access-action-message ${state.status}`} role={state.status === "error" ? "alert" : "status"}>{state.message}</span>}
  </form>;
}
