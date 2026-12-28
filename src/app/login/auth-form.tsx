"use client";

import Link from "next/link";
import { useActionState, useCallback, useState } from "react";
import { useFormStatus } from "react-dom";
import { sendMagicLink, signInWithGoogle, type AuthActionState } from "./actions";
import { TurnstileWidget } from "./turnstile-widget";

const initialState: AuthActionState = { status: "idle", message: "" };

export function AuthForm({ configured, googleEnabled, registrationOpen, captchaRequired, turnstileSiteKey }: { configured: boolean; googleEnabled: boolean; registrationOpen: boolean; captchaRequired: boolean; turnstileSiteKey: string }) {
  const [state, formAction] = useActionState(sendMagicLink, initialState);
  const [captchaToken, setCaptchaToken] = useState("");
  const handleCaptchaToken = useCallback((token: string) => setCaptchaToken(token), []);
  const captchaConfigured = !captchaRequired || Boolean(turnstileSiteKey);

  return (
    <div className="auth-card">
      <div className="auth-brand"><span className="brand-mark">L</span><span><strong>LIFE OS</strong><small>Your calm personal operating system</small></span></div>
      <div className="auth-heading"><p className="section-kicker">WELCOME</p><h1>Make space for what matters.</h1><p>Sign in without another password to remember.</p></div>

      {!configured && (
        <div className="setup-notice" role="status">
          <strong>Cloud connection is ready for configuration.</strong>
          <span>The sign-in interface is complete, but no Supabase project keys have been connected yet.</span>
        </div>
      )}

      {configured && registrationOpen && (
        <div className="setup-notice secure" role="note">
          <strong>Free during public beta</strong>
          <span>Create your private LIFE OS with Google or a magic link. No payment method required.</span>
        </div>
      )}

      {configured && !registrationOpen && (
        <div className="setup-notice secure" role="note">
          <strong>New account creation is temporarily paused</strong>
          <span>Existing accounts can still sign in below while registration is being restored.</span>
        </div>
      )}

      {configured && captchaRequired && !turnstileSiteKey && (
        <div className="setup-notice" role="alert">
          <strong>Sign-in is temporarily paused.</strong>
          <span>The security check is being configured. Please try again shortly.</span>
        </div>
      )}

      {googleEnabled && (
        <>
          <form action={signInWithGoogle}>
            <button className="google-button" type="submit" disabled={!configured}>
              <span aria-hidden="true">G</span> Continue with Google
            </button>
          </form>
          <div className="auth-divider"><span>or use a magic link</span></div>
        </>
      )}

      <form className="auth-form" action={formAction}>
        {registrationOpen && <><label htmlFor="displayName">Name <span>optional</span></label><input id="displayName" name="displayName" type="text" autoComplete="name" maxLength={80} placeholder="What should we call you?" disabled={!configured} /></>}
        <div className="auth-honeypot" aria-hidden="true"><label htmlFor="website">Website</label><input id="website" name="website" type="text" autoComplete="off" tabIndex={-1} /></div>
        <label htmlFor="email">Email address</label>
        <input id="email" name="email" type="email" autoComplete="email" inputMode="email" required maxLength={254} placeholder="you@example.com" disabled={!configured} />
        {captchaRequired && turnstileSiteKey && (
          <>
            <TurnstileWidget siteKey={turnstileSiteKey} resetKey={state.attempt ?? 0} onTokenChange={handleCaptchaToken} />
            <input type="hidden" name="captchaToken" value={captchaToken} />
            <p className="captcha-status" aria-live="polite">{captchaToken ? "Security check complete." : "Complete the security check to continue."}</p>
          </>
        )}
        <SubmitButton disabled={!configured || !captchaConfigured || (captchaRequired && !captchaToken)} inviteOnly={!registrationOpen} />
      </form>

      {state.message && <p className={`auth-message ${state.status}`} role="status">{state.message}</p>}
      <p className="auth-footnote">No guilt-based streaks. No advertising profile. Your private records stay separated by account.</p>
      <nav className="auth-policy-links" aria-label="Privacy and support"><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/support">Support</Link></nav>
    </div>
  );
}

function SubmitButton({ disabled, inviteOnly }: { disabled: boolean; inviteOnly: boolean }) {
  const { pending } = useFormStatus();
  return <button className="primary-button auth-submit" type="submit" disabled={disabled || pending}>{pending ? "Sending…" : inviteOnly ? "Send my secure sign-in link" : "Email me a sign-in link"}</button>;
}
