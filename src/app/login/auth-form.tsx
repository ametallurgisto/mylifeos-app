"use client";

import Link from "next/link";
import { useActionState, useCallback, useState } from "react";
import { useFormStatus } from "react-dom";
import { sendMagicLink, signInWithApple, signInWithGoogle, type AuthActionState } from "./actions";
import { TurnstileWidget } from "./turnstile-widget";

const initialState: AuthActionState = { status: "idle", message: "" };

export function AuthForm({ configured, googleEnabled, appleEnabled = false, registrationOpen, captchaRequired, turnstileSiteKey }: { configured: boolean; googleEnabled: boolean; appleEnabled?: boolean; registrationOpen: boolean; captchaRequired: boolean; turnstileSiteKey: string }) {
  const [state, formAction] = useActionState(sendMagicLink, initialState);
  const [captchaToken, setCaptchaToken] = useState("");
  const handleCaptchaToken = useCallback((token: string) => setCaptchaToken(token), []);
  const captchaConfigured = !captchaRequired || Boolean(turnstileSiteKey);
  const oauthEnabled = googleEnabled || appleEnabled;
  const signInOptions = googleEnabled && appleEnabled
    ? "Google, Apple, or a magic link"
    : oauthEnabled ? `${googleEnabled ? "Google" : "Apple"} or a magic link` : "a magic link";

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
          <span>Create your private LIFE OS with {signInOptions}. No payment method required.</span>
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

      {oauthEnabled && (
        <>
          <div className="auth-oauth-stack">
            {googleEnabled && (
              <form action={signInWithGoogle}>
                <button className="google-button" type="submit" disabled={!configured}>
                  <span aria-hidden="true">G</span> Continue with Google
                </button>
              </form>
            )}
            {appleEnabled && (
              <form action={signInWithApple}>
                <button className="apple-button" type="submit" disabled={!configured}>
                  <AppleMark /> Continue with Apple
                </button>
              </form>
            )}
            {(appleEnabled || registrationOpen) && (
              <p className="auth-account-hint">Already use LIFE OS? Sign in the same way so your planner stays connected.</p>
            )}
          </div>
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

function AppleMark() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

function SubmitButton({ disabled, inviteOnly }: { disabled: boolean; inviteOnly: boolean }) {
  const { pending } = useFormStatus();
  return <button className="primary-button auth-submit" type="submit" disabled={disabled || pending}>{pending ? "Sending…" : inviteOnly ? "Send my secure sign-in link" : "Email me a sign-in link"}</button>;
}
