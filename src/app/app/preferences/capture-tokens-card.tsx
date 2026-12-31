"use client";

import { useActionState, useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useAppearance } from "@/components/appearance-provider";
import {
  createCaptureToken, revokeCaptureToken, sendTestCapture,
  type CaptureTokenSummary, type CreateCaptureTokenState,
} from "./actions";

const MAX_ACTIVE_TOKENS = 10;
const TOKEN_PLACEHOLDER = "los_cap_YOUR_TOKEN";
const idleState: CreateCaptureTokenState = { status: "idle", message: "" };

type RevealedToken = { token: string; label: string };
type Notice = { ok: boolean; message: string };

const recipes = [
  {
    id: "curl",
    name: "curl",
    intro: "Run this in a terminal to check that a capture arrives.",
    build: (endpoint: string, token: string) => `curl -X POST "${endpoint}" \\
  -H "Authorization: Bearer ${token}" \\
  -H "Content-Type: application/json" \\
  -d '{"text":"Call the dentist tomorrow"}'`,
  },
  {
    id: "shortcuts",
    name: "Apple Shortcuts",
    intro: "Build this once, then run it from Siri, the Action button, or your Home Screen.",
    build: (endpoint: string, token: string) => `1. Add "Ask for Input" (Text), or "Dictate Text".
2. Add "Get Contents of URL" with this URL:
   ${endpoint}
3. Set Method to POST.
4. Under Headers, add:
   Authorization: Bearer ${token}
5. Set Request Body to JSON and add one Text field:
   text = the result of step 1`,
  },
  {
    id: "raycast",
    name: "Raycast",
    intro: "Save this as a Script Command. It uses jq, which is included with macOS 15 and later.",
    build: (endpoint: string, token: string) => `#!/bin/bash
# @raycast.schemaVersion 1
# @raycast.title Capture to LIFE OS
# @raycast.mode compact
# @raycast.argument1 { "type": "text", "placeholder": "What is on your mind?" }
set -euo pipefail

jq -n --arg text "$1" '{text: $text}' |
  curl -fsS -o /dev/null -X POST "${endpoint}" \\
    -H "Authorization: Bearer ${token}" \\
    -H "Content-Type: application/json" \\
    --data-binary @-
echo "Captured"`,
  },
  {
    id: "agent",
    name: "AI Agent",
    intro: "Paste this into your agent's instructions. Keep the token in its secret store if it has one.",
    build: (endpoint: string, token: string) => `When I ask you to remember or capture something, add it to my LIFE OS Inbox:

POST ${endpoint}
Authorization: Bearer ${token}
Content-Type: application/json
Idempotency-Key: <a new unique ID for each thought, 8-200 characters>

{"text": "<the thought, in my own words>"}

- Send one request per thought, with no other JSON fields.
- 201 means saved. 200 means it was already saved.
- If a request times out, retry with the same Idempotency-Key.
- On 429, wait for the Retry-After seconds before trying again.
- This token can only add captures. It cannot read or change my planner.`,
  },
] as const;

type RecipeId = (typeof recipes)[number]["id"];

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers and non-HTTPS origins have no async clipboard.
    const previousFocus = document.activeElement;
    const field = document.createElement("textarea");
    field.value = text;
    field.readOnly = true;
    field.className = "sr-only";
    document.body.append(field);
    field.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    field.remove();
    if (previousFocus instanceof HTMLElement) previousFocus.focus();
    return copied;
  }
}

function CopyButton({ text, label, className }: { text: string; label: string; className: string }) {
  const { play } = useAppearance();
  const [result, setResult] = useState<"idle" | "copied" | "blocked">("idle");
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy() {
    const copied = await copyText(text);
    play(copied ? "tap" : "attention");
    setResult(copied ? "copied" : "blocked");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setResult("idle"), copied ? 2200 : 6000);
  }

  return (
    <>
      <button className={className} type="button" onClick={copy}>{result === "copied" ? "Copied" : label}</button>
      <span className={result === "blocked" ? "capture-tokens-copy-note" : "sr-only"} role="status">
        {result === "copied" ? "Copied to clipboard" : result === "blocked" ? "Copying was blocked. Select the text and copy it yourself." : ""}
      </span>
    </>
  );
}

// The current minute, or 0 while rendering on the server, so relative times never break hydration.
const subscribeToMinute = (onChange: () => void) => {
  const interval = window.setInterval(onChange, 60_000);
  return () => window.clearInterval(interval);
};
const currentMinute = () => Math.floor(Date.now() / 60_000);
const serverMinute = () => 0;

function formatMoment(iso: string, nowMinute: number): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "recently";
  if (nowMinute) {
    const minutes = nowMinute - Math.floor(date.getTime() / 60_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    if (minutes < 1440) return `${Math.floor(minutes / 60)} hr ago`;
    if (minutes < 10_080) {
      const days = Math.floor(minutes / 1440);
      return days === 1 ? "yesterday" : `${days} days ago`;
    }
  }
  return new Intl.DateTimeFormat("en", {
    month: "short", day: "numeric", year: "numeric", timeZone: nowMinute ? undefined : "UTC",
  }).format(date);
}

function TokenDetails({ token, nowMinute }: { token: CaptureTokenSummary; nowMinute: number }) {
  return (
    <div className="capture-tokens-row-copy">
      <strong>{token.label}</strong>
      <p>
        <code>{token.tokenPrefix}…</code>
        <span>{token.lastUsedAt ? <>Last used <time dateTime={token.lastUsedAt}>{formatMoment(token.lastUsedAt, nowMinute)}</time></> : "Never used"}</span>
      </p>
    </div>
  );
}

function ActiveTokenRow({ token, nowMinute, onRevoked }: {
  token: CaptureTokenSummary;
  nowMinute: number;
  onRevoked: (token: CaptureTokenSummary, message: string) => void;
}) {
  const { play } = useAppearance();
  const [stage, setStage] = useState<"idle" | "confirming" | "cancelled">("idle");
  const [error, setError] = useState("");
  const [pending, startRevoke] = useTransition();

  function revoke() {
    setError("");
    startRevoke(async () => {
      const result = await revokeCaptureToken(token.id).catch((): Notice => ({
        ok: false, message: "The connection was interrupted, so the token may still work. Please try again.",
      }));
      if (result.ok) {
        play("toggleOff");
        onRevoked(token, result.message);
      } else {
        play("attention");
        setError(result.message);
      }
    });
  }

  return (
    <li className={stage === "confirming" ? "capture-tokens-row confirming" : "capture-tokens-row"}>
      <TokenDetails token={token} nowMinute={nowMinute} />
      {stage === "confirming" ? (
        <div className="capture-tokens-confirm" role="group" aria-label={`Revoke ${token.label}?`}>
          <p>Anything using this token will stop working.</p>
          <button key="cancel" className="secondary-button" type="button" autoFocus disabled={pending} onClick={() => { setStage("cancelled"); setError(""); }}>Cancel</button>
          <button key="confirm" className="capture-tokens-danger-button" type="button" disabled={pending} onClick={revoke}>{pending ? "Revoking…" : "Confirm revoke"}</button>
        </div>
      ) : (
        <button key="revoke" className="text-button danger" type="button" aria-label={`Revoke ${token.label}`} autoFocus={stage === "cancelled"} onClick={() => setStage("confirming")}>Revoke</button>
      )}
      {error && <p className="capture-tokens-status error" role="alert">{error}</p>}
    </li>
  );
}

function RevealPanel({ revealed, onDone }: { revealed: RevealedToken; onDone: () => void }) {
  const { play } = useAppearance();
  const heading = useRef<HTMLHeadingElement>(null);
  const [result, setResult] = useState<Notice | null>(null);
  const [testing, startTest] = useTransition();

  // The create form that had focus is gone, so bring keyboard and screen-reader users here.
  useEffect(() => heading.current?.focus(), []);

  function test() {
    setResult(null);
    startTest(async () => {
      const outcome = await sendTestCapture(revealed.token).catch((): Notice => ({
        ok: false, message: "The connection was interrupted. Check your Inbox before sending another test.",
      }));
      play(outcome.ok ? "capture" : "attention");
      setResult(outcome);
    });
  }

  return (
    <div className="capture-tokens-reveal">
      <h3 ref={heading} tabIndex={-1}>“{revealed.label}” is ready.</h3>
      <p>Shown once. Copy this token into your Shortcut or secret store—you will not see it again.</p>
      <input
        className="capture-tokens-secret" aria-label="New capture token" value={revealed.token}
        readOnly spellCheck={false} autoComplete="off" autoCapitalize="none" data-1p-ignore data-lpignore="true"
        onFocus={(event) => event.currentTarget.select()}
      />
      <div className="capture-tokens-actions">
        <CopyButton className="primary-button" text={revealed.token} label="Copy token" />
        <button className="secondary-button" type="button" disabled={testing} onClick={test}>{testing ? "Sending…" : "Send a test capture"}</button>
        <button className="text-button" type="button" onClick={onDone}>Done — hide token</button>
      </div>
      <div role="status">{result && <p className={`capture-tokens-status ${result.ok ? "success" : "error"}`}>{result.message}</p>}</div>
    </div>
  );
}

function SetupRecipes({ siteUrl, token }: { siteUrl: string; token: string | null }) {
  const [selected, setSelected] = useState<RecipeId>("curl");
  const recipe = recipes.find(({ id }) => id === selected) ?? recipes[0];
  const code = recipe.build(`${siteUrl}/api/capture`, token ?? TOKEN_PLACEHOLDER);

  return (
    <details className="capture-tokens-recipes">
      <summary>Setup recipes</summary>
      <div className="capture-tokens-recipe-tabs" role="group" aria-label="Choose a setup recipe">
        {recipes.map(({ id, name }) => (
          <button key={id} type="button" className={id === selected ? "active" : undefined} aria-pressed={id === selected} onClick={() => setSelected(id)}>{name}</button>
        ))}
      </div>
      <p>{recipe.intro}</p>
      <pre className="capture-tokens-code" tabIndex={0} role="region" aria-label={`${recipe.name} setup`}><code>{code}</code></pre>
      <div className="capture-tokens-actions">
        <CopyButton key={recipe.id} className="secondary-button" text={code} label="Copy recipe" />
        <small>{token ? "Includes your new token until you hide it." : <>Replace <code>{TOKEN_PLACEHOLDER}</code> with your own token.</>}</small>
      </div>
    </details>
  );
}

export function CaptureTokensCard({ initialTokens, siteUrl, unavailable = false }: {
  initialTokens: CaptureTokenSummary[];
  siteUrl: string;
  unavailable?: boolean;
}) {
  const { play } = useAppearance();
  const nowMinute = useSyncExternalStore(subscribeToMinute, currentMinute, serverMinute);
  const [label, setLabel] = useState("");
  // The only place the plaintext token lives in the browser. Never persist it.
  const [revealed, setRevealed] = useState<RevealedToken | null>(null);
  const [returnToLabel, setReturnToLabel] = useState(false);
  const [revokeMessage, setRevokeMessage] = useState("");
  const listHeading = useRef<HTMLHeadingElement>(null);

  const [createNotice, createAction, creating] = useActionState(async (_previous: Notice | null, formData: FormData): Promise<Notice | null> => {
    const result = await createCaptureToken(idleState, formData).catch((): CreateCaptureTokenState => ({
      status: "error", message: "The connection was interrupted. Check your token list, then try again.",
    }));
    if (result.status !== "success" || !result.createdToken) {
      play("attention");
      return { ok: false, message: result.message };
    }
    play("complete");
    setLabel("");
    setRevokeMessage("");
    setRevealed({ token: result.createdToken, label: result.createdLabel ?? "Your token" });
    return null;
  }, null);

  // Server Actions revalidate this page, so the list always comes straight from props.
  const activeTokens = initialTokens.filter((token) => !token.revokedAt);
  const revokedTokens = initialTokens.filter((token) => token.revokedAt);
  const atLimit = activeTokens.length >= MAX_ACTIVE_TOKENS;

  function handleRevoked(token: CaptureTokenSummary, message: string) {
    if (revealed?.token.startsWith(token.tokenPrefix)) setRevealed(null);
    setRevokeMessage(message);
    listHeading.current?.focus();
  }

  return (
    <section className="preferences-card capture-tokens-card" id="capture-tokens" aria-labelledby="capture-tokens-heading">
      <div className="preferences-card-heading">
        <span aria-hidden="true">05</span>
        <div><p className="section-kicker">CAPTURE FROM ANYWHERE</p><h2 id="capture-tokens-heading">Send thoughts to your Inbox from any device or agent.</h2><p>Give each device or tool its own token. Tokens can only add captures—they can never read, edit, or delete your planner.</p></div>
      </div>

      {revealed && <RevealPanel key={revealed.token} revealed={revealed} onDone={() => { setRevealed(null); setReturnToLabel(true); }} />}

      {unavailable ? (
        <div className="delivery-notice" role="note"><span aria-hidden="true">i</span><p><strong>Capture tokens are almost ready.</strong> You can create one here once the latest database migration is applied. Nothing else in your planner is affected.</p></div>
      ) : (
        <>
          {!revealed && (
            <form action={createAction} className="capture-tokens-create">
              <label htmlFor="capture-token-label">Token name</label>
              <div className="capture-tokens-create-row">
                <input id="capture-token-label" name="label" value={label} onChange={(event) => setLabel(event.target.value)} placeholder="iPhone Shortcut, Raycast, or Instinct" autoComplete="off" autoFocus={returnToLabel} required maxLength={80} aria-describedby={atLimit ? "capture-token-limit" : undefined} />
                <button className="primary-button" type="submit" disabled={creating || atLimit}>{creating ? "Creating…" : "Create token"}</button>
              </div>
              {atLimit && <p className="capture-hint" id="capture-token-limit">You have reached {MAX_ACTIVE_TOKENS} active tokens. Revoke an unused one to create another.</p>}
              {createNotice && !creating && <p className="capture-tokens-status error" role="alert">{createNotice.message}</p>}
            </form>
          )}

          <div className="capture-tokens-list-head">
            <h3 ref={listHeading} tabIndex={-1}>Your tokens</h3>
            <span className="capture-chip capture-tokens-count">{activeTokens.length} / {MAX_ACTIVE_TOKENS} active</span>
          </div>
          <div role="status">{revokeMessage && <p className="capture-tokens-status success">{revokeMessage}</p>}</div>
          {activeTokens.length > 0
            ? <ul className="capture-tokens-list">{activeTokens.map((token) => <ActiveTokenRow key={token.id} token={token} nowMinute={nowMinute} onRevoked={handleRevoked} />)}</ul>
            : <p className="capture-tokens-empty">No active tokens. Create one when you want to capture from outside LIFE OS.</p>}

          {revokedTokens.length > 0 && (
            <details className="capture-tokens-revoked">
              <summary>Revoked tokens ({revokedTokens.length})</summary>
              <ul className="capture-tokens-list">
                {revokedTokens.map((token) => <li key={token.id} className="capture-tokens-row revoked"><TokenDetails token={token} nowMinute={nowMinute} /><span className="capture-chip neutral">Revoked</span></li>)}
              </ul>
            </details>
          )}

          <SetupRecipes siteUrl={siteUrl} token={revealed?.token ?? null} />
        </>
      )}
    </section>
  );
}
