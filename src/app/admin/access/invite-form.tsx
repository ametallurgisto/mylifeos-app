"use client";

import { useActionState } from "react";
import { inviteUser, type AccessActionState } from "./actions";

const initialState: AccessActionState = { status: "idle", message: "" };

export function InviteForm() {
  const [state, action, pending] = useActionState(inviteUser, initialState);
  return (
    <form action={action} className="admin-invite-form">
      <label><span>Email address</span><input type="email" name="email" autoComplete="email" required maxLength={254} placeholder="person@example.com" /></label>
      <button className="primary-button" type="submit" disabled={pending}>{pending ? "Sending…" : "Send invitation"}</button>
      {state.message && <p className={`preferences-message ${state.status}`} role={state.status === "error" ? "alert" : "status"}>{state.message}</p>}
    </form>
  );
}
