"use client";

import { startTransition, useActionState, useEffect, useRef, useState, useSyncExternalStore, useTransition, type FormEvent } from "react";
import { useAppearance } from "@/components/appearance-provider";
import {
  createAiToken, revokeCaptureToken, sendTestCapture, testAiConnection,
  type AiActivityReadSummary, type AiActivitySummary, type AiScope, type AiTokenSummary, type CreateAiTokenState,
} from "./actions";

const MAX_ACTIVE_TOKENS = 10;
const idleState: CreateAiTokenState = { status: "idle", message: "" };

type RevealedToken = { token: string; label: string; scopes: AiScope[] };
type Notice = { ok: boolean; message: string };

const scopeText: Record<AiScope, { chip: string; label: string; detail: string }> = {
  "inbox:write": { chip: "Add to Inbox", label: "Add captures", detail: "New thoughts land in your Inbox." },
  "plan:read": { chip: "Read schedule", label: "Read schedule & briefing", detail: "Today, this week, and your time blocks." },
  "schedule:write": { chip: "Schedule time", label: "Schedule & time blocks", detail: "Plan tasks and protect time." },
  "gtd:read": { chip: "Read GTD", label: "Read lists & Inbox", detail: "Next actions, projects, and waiting items." },
  "gtd:write": { chip: "Update GTD", label: "Add, clarify & complete", detail: "Keep your lists moving." },
  "reflect:write": { chip: "Add to journal", label: "Append to today", detail: "Adds below your words. Never replaces them." },
  "reflect:read": { chip: "Read journal", label: "Read private journal", detail: "Off unless you turn it on here." },
};
const allScopes = Object.keys(scopeText) as AiScope[];

const scopeGroups: { name: string; scopes: AiScope[] }[] = [
  { name: "Inbox", scopes: ["inbox:write"] },
  { name: "Schedule & Today", scopes: ["plan:read", "schedule:write"] },
  { name: "GTD", scopes: ["gtd:read", "gtd:write"] },
  { name: "Daily Journal / Reflection", scopes: ["reflect:write", "reflect:read"] },
];

const inboxOnly: AiScope[] = ["inbox:write"];
const planning: AiScope[] = ["inbox:write", "plan:read", "gtd:read", "gtd:write", "schedule:write"];
// No preset includes reflect:read. Sharing the journal is always a separate, deliberate choice.
const presets: { id: string; name: string; detail: string; scopes: AiScope[] }[] = [
  { id: "inbox", name: "Inbox only", detail: "Adds captures. Cannot read, edit, or delete anything.", scopes: inboxOnly },
  { id: "planning", name: "Schedule & GTD", detail: "Reads and updates your schedule and lists.", scopes: planning },
  { id: "reflection", name: "Schedule, GTD & Reflection writer", detail: "Also adds notes to today’s journal, without reading it.", scopes: [...planning, "reflect:write"] },
];
const sameScopes = (a: AiScope[], b: AiScope[]) => a.length === b.length && a.every((scope) => b.includes(scope));

type Recipe = {
  id: string;
  name: string;
  intro: string;
  /** Needs the AI endpoints, not just the original Capture API. */
  ai: boolean;
  note?: string;
  build: (siteUrl: string, token: string, v2: boolean) => string;
};

const recipes: Recipe[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    ai: true,
    intro: "Run this once in your terminal. It adds LIFE OS to every project on this computer.",
    note: "Run /mcp inside Claude Code to confirm it is connected.",
    build: (siteUrl, token) => `claude mcp add --transport http --scope user life-os ${siteUrl}/api/mcp --header "Authorization: Bearer ${token}"`,
  },
  {
    id: "claude-desktop",
    name: "Claude Desktop",
    ai: true,
    intro: "Add LIFE OS as a custom connector. Anthropic’s cloud makes these requests, not your computer.",
    note: "Request headers are not offered on every Claude plan yet. If you do not see that field, use Claude Code instead.",
    build: (siteUrl, token) => `1. Open Settings → Connectors.
2. Choose Add custom connector.
3. Name: LIFE OS
   URL: ${siteUrl}/api/mcp
4. Under request headers, add:
   Authorization: Bearer ${token}
5. Save, then turn LIFE OS on for a conversation.`,
  },
  {
    id: "codex",
    name: "Codex",
    ai: true,
    intro: "Add the server to ~/.codex/config.toml, and keep the token in your shell environment.",
    note: "bearer_token_env_var takes the variable’s name, LIFE_OS_TOKEN, not the token itself.",
    build: (siteUrl, token) => `# ~/.codex/config.toml
[mcp_servers.life-os]
url = "${siteUrl}/api/mcp"
bearer_token_env_var = "LIFE_OS_TOKEN"

# Your shell profile, such as ~/.zshrc
export LIFE_OS_TOKEN="${token}"`,
  },
  {
    id: "gemini",
    name: "Gemini CLI",
    ai: true,
    intro: "Add this to ~/.gemini/settings.json for Gemini CLI, Google’s terminal app.",
    note: "Leave tool confirmations on, so Gemini CLI asks before it changes your planner.",
    build: (siteUrl, token) => `{
  "mcpServers": {
    "life-os": {
      "httpUrl": "${siteUrl}/api/mcp",
      "headers": {
        "Authorization": "Bearer ${token}"
      }
    }
  }
}`,
  },
  {
    id: "rest",
    name: "REST / Shortcuts",
    ai: false,
    intro: "For Apple Shortcuts and any tool that can send a web request with a header.",
    build: (siteUrl, token, v2) => `Header for every request:
Authorization: Bearer ${token}

Apple Shortcuts:
1. Add "Ask for Input" (Text), or "Dictate Text".
2. Add "Get Contents of URL":
   ${siteUrl}/api/capture
3. Set Method to POST and add the header above.
4. Set Request Body to JSON and add one Text field:
   text = the result of step 1${v2 ? `

Endpoints, each limited by the token's permissions:
${siteUrl}/api/capture         Inbox
${siteUrl}/api/ai/today        Today briefing
${siteUrl}/api/ai/schedule     Schedule & time blocks
${siteUrl}/api/ai/gtd          GTD lists
${siteUrl}/api/ai/reflection   Daily Journal` : ""}`,
  },
  {
    id: "curl",
    name: "curl",
    ai: false,
    intro: "Run this in a terminal to check that a capture arrives in your Inbox.",
    build: (siteUrl, token) => `curl -X POST "${siteUrl}/api/capture" \\
  -H "Authorization: Bearer ${token}" \\
  -H "Content-Type: application/json" \\
  -d '{"text":"Call the dentist tomorrow"}'`,
  },
];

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

function ScopeChips({ scopes }: { scopes: AiScope[] }) {
  if (scopes.length === 0) return <p className="ai-token-scopes"><span className="capture-chip neutral">Permissions could not be loaded</span></p>;
  return (
    <ul className="ai-token-scopes" aria-label="Permissions">
      {allScopes.filter((scope) => scopes.includes(scope)).map((scope) => (
        <li key={scope} className={`capture-chip ${scope === "reflect:read" ? "amber" : "neutral"}`}>{scopeText[scope].chip}</li>
      ))}
    </ul>
  );
}

function TokenDetails({ token, nowMinute }: { token: AiTokenSummary; nowMinute: number }) {
  return (
    <div className="capture-tokens-row-copy">
      <strong>{token.label}</strong>
      <p>
        <code>{token.tokenPrefix}…</code>
        <span>{token.lastUsedAt ? <>Last used <time dateTime={token.lastUsedAt}>{formatMoment(token.lastUsedAt, nowMinute)}</time></> : "Never used"}</span>
      </p>
      <ScopeChips scopes={token.scopes} />
    </div>
  );
}

function ActiveTokenRow({ token, nowMinute, onRevoked }: {
  token: AiTokenSummary;
  nowMinute: number;
  onRevoked: (token: AiTokenSummary, message: string) => void;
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
          <p>Anything using this connection will stop working.</p>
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

function ScopePicker({ scopes, onChange }: { scopes: AiScope[]; onChange: (scopes: AiScope[]) => void }) {
  const { play } = useAppearance();
  const custom = !presets.some((preset) => sameScopes(preset.scopes, scopes));

  function toggle(scope: AiScope, on: boolean) {
    play(on ? "toggleOn" : "toggleOff");
    onChange(allScopes.filter((item) => (item === scope ? on : scopes.includes(item))));
  }

  return (
    <>
      <fieldset className="ai-scope-presets">
        <legend>What can it do?</legend>
        {presets.map((preset) => {
          const selected = sameScopes(preset.scopes, scopes);
          return (
            <label key={preset.id} className={selected ? "selected" : undefined}>
              <input type="radio" name="connection-preset" checked={selected} onChange={() => { play("tap"); onChange(preset.scopes); }} />
              <span><strong>{preset.name}</strong><small>{preset.detail}</small></span>
            </label>
          );
        })}
      </fieldset>
      <details className="ai-scope-customize">
        <summary>Customize permissions{custom && <span className="capture-chip brand">Custom · {scopes.length}</span>}</summary>
        <div className="ai-scope-groups">
          {scopeGroups.map((group) => (
            <fieldset key={group.name} className="ai-scope-group">
              <legend>{group.name}</legend>
              {group.scopes.map((scope) => (
                <label key={scope}>
                  <input type="checkbox" checked={scopes.includes(scope)} onChange={(event) => toggle(scope, event.target.checked)} />
                  <span><strong>{scopeText[scope].label}</strong><small>{scopeText[scope].detail}</small></span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      </details>
      {/* Outside the disclosure, so collapsing it never hides the warning. */}
      <div role="status">
        {scopes.includes("reflect:read") && <p className="ai-scope-warning">This AI provider will receive your private journal text.</p>}
        {scopes.length === 0 && <p className="capture-hint">Choose at least one permission.</p>}
      </div>
    </>
  );
}

function RevealPanel({ revealed, v2Unavailable, onDone }: { revealed: RevealedToken; v2Unavailable: boolean; onDone: () => void }) {
  const { play } = useAppearance();
  const heading = useRef<HTMLHeadingElement>(null);
  const [result, setResult] = useState<Notice | null>(null);
  const [running, setRunning] = useState<"connection" | "capture" | null>(null);
  const [testing, startTest] = useTransition();
  const canCapture = revealed.token.startsWith("los_cap_") && revealed.scopes.includes("inbox:write");

  // The create form that had focus is gone, so bring keyboard and screen-reader users here.
  useEffect(() => heading.current?.focus(), []);

  function test(kind: "connection" | "capture") {
    setResult(null);
    setRunning(kind);
    startTest(async () => {
      const outcome = kind === "connection"
        ? await testAiConnection(revealed.token).catch((): Notice => ({
            ok: false, message: "The request was interrupted. Nothing was changed—please try again.",
          }))
        : await sendTestCapture(revealed.token).catch((): Notice => ({
            ok: false, message: "The connection was interrupted. Check your Inbox before sending another test.",
          }));
      play(!outcome.ok ? "attention" : kind === "capture" ? "capture" : "toggleOn");
      setResult(outcome);
    });
  }

  return (
    <div className="capture-tokens-reveal">
      <h3 ref={heading} tabIndex={-1}>“{revealed.label}” is ready.</h3>
      <p>Shown once. Copy this token into your app’s settings or a password manager—never into an AI chat.</p>
      <input
        className="capture-tokens-secret" aria-label="New connection token" value={revealed.token}
        readOnly spellCheck={false} autoComplete="off" autoCapitalize="none" data-1p-ignore data-lpignore="true"
        onFocus={(event) => event.currentTarget.select()}
      />
      <ScopeChips scopes={revealed.scopes} />
      <div className="capture-tokens-actions">
        <CopyButton className="primary-button" text={revealed.token} label="Copy token" />
        {!v2Unavailable && <button className="secondary-button" type="button" disabled={testing} onClick={() => test("connection")}>{testing && running === "connection" ? "Checking…" : "Test connection"}</button>}
        {canCapture && <button className="secondary-button" type="button" disabled={testing} onClick={() => test("capture")}>{testing && running === "capture" ? "Sending…" : "Send a test capture"}</button>}
        <button className="text-button" type="button" onClick={onDone}>Done — hide token</button>
      </div>
      <div role="status">{result && <p className={`capture-tokens-status ${result.ok ? "success" : "error"}`}>{result.message}</p>}</div>
    </div>
  );
}

const readText: Record<string, string> = {
  get_today_briefing: "your Today briefing",
  get_schedule: "your schedule",
  list_gtd: "your GTD lists",
  get_reflections: "your private journal",
};

function describeReads({ tokenLabel, action, count }: AiActivityReadSummary) {
  const times = count === 1 ? "once" : count === 2 ? "twice" : `${count} times`;
  return `${tokenLabel} read ${readText[action] ?? "your planner"} ${times} in the last 24h`;
}

function RecentActivity({ activity, nowMinute }: { activity: AiActivitySummary; nowMinute: number }) {
  const { changes, readSummary } = activity;
  return (
    <details className="ai-activity">
      <summary>Recent AI activity</summary>
      {changes.length > 0 ? (
        <ul className="ai-activity-changes" aria-label="Changes">
          {changes.map((change) => (
            <li key={change.id}>
              <span><strong>{change.tokenLabel}</strong> · {change.summary}</span>
              {change.createdAt && <time dateTime={change.createdAt}>{formatMoment(change.createdAt, nowMinute)}</time>}
            </li>
          ))}
        </ul>
      ) : <p className="ai-activity-empty">No changes yet. Anything a connection adds or updates will be listed here.</p>}
      {readSummary.length > 0 && (
        <div className="ai-activity-reads">
          <h4>Read summary</h4>
          <ul>{readSummary.map((read) => <li key={`${read.tokenLabel}:${read.action}`}>{describeReads(read)}</li>)}</ul>
        </div>
      )}
    </details>
  );
}

function SetupRecipes({ siteUrl, token, v2Unavailable }: { siteUrl: string; token: string | null; v2Unavailable: boolean }) {
  const available = v2Unavailable ? recipes.filter((recipe) => !recipe.ai) : recipes;
  const [selected, setSelected] = useState(available[0].id);
  const recipe = available.find(({ id }) => id === selected) ?? available[0];
  const placeholder = recipe.ai ? "los_ai_YOUR_TOKEN" : "los_cap_YOUR_TOKEN";
  const code = recipe.build(siteUrl, token ?? placeholder, !v2Unavailable);

  return (
    <details className="capture-tokens-recipes">
      <summary>Setup recipes</summary>
      <div className="capture-tokens-recipe-tabs" role="group" aria-label="Choose a setup recipe">
        {available.map(({ id, name }) => (
          <button key={id} type="button" className={id === recipe.id ? "active" : undefined} aria-pressed={id === recipe.id} onClick={() => setSelected(id)}>{name}</button>
        ))}
      </div>
      <label className="ai-recipe-select">Set up with
        <select value={recipe.id} onChange={(event) => setSelected(event.target.value)}>
          {available.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <p>{recipe.intro}</p>
      <pre className="capture-tokens-code" tabIndex={0} role="region" aria-label={`${recipe.name} setup`}><code>{code}</code></pre>
      {recipe.note && <p className="capture-hint">{recipe.note}</p>}
      {recipe.id === "rest" && <p className="capture-hint">Instinct: support for custom MCP servers or REST tools is unverified, so check its settings before relying on it.</p>}
      <div className="capture-tokens-actions">
        <CopyButton key={recipe.id} className="secondary-button" text={code} label="Copy recipe" />
        <small>{token ? "Includes your new token until you hide it." : <>Replace <code>{placeholder}</code> with your own token.</>} Keep tokens in app settings, never in a chat.</small>
      </div>
    </details>
  );
}

export function CaptureTokensCard({ initialTokens, activity, siteUrl, unavailable = false, v2Unavailable = false }: {
  /** Null when the list could not be loaded. */
  initialTokens: AiTokenSummary[] | null;
  activity: AiActivitySummary;
  siteUrl: string;
  unavailable?: boolean;
  v2Unavailable?: boolean;
}) {
  const { play } = useAppearance();
  const nowMinute = useSyncExternalStore(subscribeToMinute, currentMinute, serverMinute);
  const [label, setLabel] = useState("");
  const [chosenScopes, setChosenScopes] = useState<AiScope[]>(inboxOnly);
  // The only place the plaintext token lives in the browser. Never persist it.
  const [revealed, setRevealed] = useState<RevealedToken | null>(null);
  const [returnToLabel, setReturnToLabel] = useState(false);
  const [revokeMessage, setRevokeMessage] = useState("");
  const listHeading = useRef<HTMLHeadingElement>(null);
  const scopes = v2Unavailable ? inboxOnly : chosenScopes;

  // Server Actions revalidate this page. If one reload fails, keep the last list so Revoke stays within reach.
  const [tokens, setTokens] = useState(initialTokens);
  if (initialTokens && initialTokens !== tokens) setTokens(initialTokens);

  const [createNotice, createAction, creating] = useActionState(async (_previous: Notice | null, formData: FormData): Promise<Notice | null> => {
    const result = await createAiToken(idleState, formData).catch((): CreateAiTokenState => ({
      status: "error", message: "The request was interrupted. Check your connection list, then try again.",
    }));
    if (result.status !== "success" || !result.createdToken) {
      play("attention");
      return { ok: false, message: result.message };
    }
    play("complete");
    setLabel("");
    setChosenScopes(inboxOnly);
    setRevokeMessage("");
    setRevealed({ token: result.createdToken, label: result.createdLabel ?? "Your connection", scopes: result.createdScopes ?? [] });
    return null;
  }, null);

  // Submitted by hand, because React resets a form after its `action` and would undo the visible choices.
  function create(event: FormEvent) {
    event.preventDefault();
    if (creating) return;
    const formData = new FormData();
    formData.set("label", label);
    for (const scope of scopes) formData.append("scopes", scope);
    startTransition(() => createAction(formData));
  }

  const activeTokens = (tokens ?? []).filter((token) => !token.revokedAt);
  const revokedTokens = (tokens ?? []).filter((token) => token.revokedAt);
  const atLimit = activeTokens.length >= MAX_ACTIVE_TOKENS;

  function handleRevoked(token: AiTokenSummary, message: string) {
    if (revealed?.token.startsWith(token.tokenPrefix)) setRevealed(null);
    setRevokeMessage(message);
    listHeading.current?.focus();
  }

  return (
    <section className="preferences-card capture-tokens-card" id="capture-tokens" aria-labelledby="capture-tokens-heading">
      <div className="preferences-card-heading">
        <span aria-hidden="true">05</span>
        <div><p className="section-kicker">AI &amp; CAPTURE CONNECTIONS</p><h2 id="capture-tokens-heading">Connect AI assistants, Shortcuts, and external tools.</h2><p>Give each one its own connection, with only the permissions it needs. Revoke any of them at any time.</p></div>
      </div>
      <p className="ai-connections-note">AI assistants check your plan on their own schedule — LIFE OS never sends prompts out on its own.</p>

      {revealed && <RevealPanel key={revealed.token} revealed={revealed} v2Unavailable={v2Unavailable} onDone={() => { setRevealed(null); setReturnToLabel(true); }} />}

      {unavailable ? (
        <div className="delivery-notice" role="note"><span aria-hidden="true">i</span><p><strong>Connections are almost ready.</strong> You can create one here once the latest database migration is applied. Nothing else in your planner is affected.</p></div>
      ) : (
        <>
          {!revealed && (
            <form onSubmit={create} className="capture-tokens-create">
              <label htmlFor="capture-token-label">Connection name</label>
              <input id="capture-token-label" name="label" value={label} onChange={(event) => setLabel(event.target.value)} placeholder={v2Unavailable ? "iPhone Shortcut or Raycast" : "Claude, Codex, or iPhone Shortcut"} autoComplete="off" autoFocus={returnToLabel} required maxLength={80} aria-describedby={atLimit ? "capture-token-limit" : undefined} />
              {v2Unavailable
                ? <p className="capture-hint">New connections are Inbox only: they add captures and cannot read, edit, or delete anything.</p>
                : <ScopePicker scopes={scopes} onChange={setChosenScopes} />}
              <button className="primary-button" type="submit" disabled={creating || atLimit || scopes.length === 0}>{creating ? "Creating…" : "Create connection"}</button>
              {atLimit && <p className="capture-hint" id="capture-token-limit">You have reached {MAX_ACTIVE_TOKENS} active connections. Revoke an unused one to create another.</p>}
              {createNotice && !creating && <p className="capture-tokens-status error" role="alert">{createNotice.message}</p>}
            </form>
          )}

          <div className="capture-tokens-list-head">
            <h3 ref={listHeading} tabIndex={-1}>Your connections</h3>
            {tokens && <span className="capture-chip capture-tokens-count">{activeTokens.length} / {MAX_ACTIVE_TOKENS} active</span>}
          </div>
          <div role="status">
            {revokeMessage && <p className="capture-tokens-status success">{revokeMessage}</p>}
            {!initialTokens && <p className="capture-tokens-status error">Your connections could not be refreshed. They still work as before. Reload the page to try again.</p>}
          </div>
          {activeTokens.length > 0
            ? <ul className="capture-tokens-list">{activeTokens.map((token) => <ActiveTokenRow key={token.id} token={token} nowMinute={nowMinute} onRevoked={handleRevoked} />)}</ul>
            : tokens && <p className="capture-tokens-empty">No active connections. Create one when you want help from outside LIFE OS.</p>}

          {revokedTokens.length > 0 && (
            <details className="capture-tokens-revoked">
              <summary>Revoked connections ({revokedTokens.length})</summary>
              <ul className="capture-tokens-list">
                {revokedTokens.map((token) => <li key={token.id} className="capture-tokens-row revoked"><TokenDetails token={token} nowMinute={nowMinute} /><span className="capture-chip neutral">Revoked</span></li>)}
              </ul>
            </details>
          )}

          {!v2Unavailable && <RecentActivity activity={activity} nowMinute={nowMinute} />}
          <SetupRecipes siteUrl={siteUrl} token={revealed?.token ?? null} v2Unavailable={v2Unavailable} />
        </>
      )}
    </section>
  );
}
