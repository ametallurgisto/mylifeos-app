"use client";

import { useActionState } from "react";
import { submitSupportRequest, type SupportState } from "./actions";

const initialState: SupportState = { status: "idle", message: "" };

export function SupportForm() {
  const [state, action, pending] = useActionState(submitSupportRequest, initialState);

  return (
    <form action={action} className="support-form">
      <label><span>What can we help with?</span><input name="subject" required minLength={3} maxLength={120} placeholder="A short subject" /></label>
      <label><span>Details</span><textarea name="message" required minLength={10} maxLength={5000} rows={7} placeholder="Tell us what happened, what you expected, and what device you were using." /></label>
      <p>Do not include passwords, magic links, financial account numbers, or medical records.</p>
      {state.message && <div className={`support-message ${state.status}`} role={state.status === "error" ? "alert" : "status"}>{state.message}</div>}
      <button className="primary-button" type="submit" disabled={pending}>{pending ? "Sending safely…" : "Send support request"}</button>
    </form>
  );
}
