import Link from "next/link";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getAuthenticatedPlannerContext } from "@/lib/planner-data";
import { loadPlannerPreferences } from "@/lib/preferences-data";
import { AppearanceControls } from "@/components/appearance-provider";
import { BrandMark } from "@/components/icons";
import { AmbientBackdrop } from "@/components/motion-primitives";
import type { AiActivitySummary, AiScope, AiTokenSummary } from "./actions";
import { CaptureTokensCard } from "./capture-tokens-card";
import { DataControls } from "./data-controls";
import { PreferencesForm } from "./preferences-form";
import { getAccessContext } from "@/lib/access-control";
import { getSiteUrl } from "@/lib/site-url";

export const dynamic = "force-dynamic";

const knownScopes: Record<AiScope, true> = {
  "inbox:write": true, "plan:read": true, "gtd:read": true, "gtd:write": true,
  "schedule:write": true, "reflect:read": true, "reflect:write": true,
};
const isScope = (value: unknown): value is AiScope => typeof value === "string" && Object.hasOwn(knownScopes, value);
const text = (value: unknown) => (typeof value === "string" && value ? value : null);
const records = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((row) => typeof row === "object" && row !== null) : [];

function toTokens(rows: unknown): AiTokenSummary[] {
  return records(rows).flatMap((row) => {
    const id = text(row.id);
    if (!id) return [];
    const tokenPrefix = text(row.token_prefix) ?? "los_";
    return [{
      id,
      label: text(row.label) ?? "Unnamed connection",
      tokenPrefix,
      // The original list has no scopes. Only the los_cap_ format is certain to be Inbox-only.
      scopes: Array.isArray(row.scopes) ? row.scopes.filter(isScope) : tokenPrefix.startsWith("los_cap_") ? ["inbox:write"] : [],
      createdAt: text(row.created_at) ?? "",
      lastUsedAt: text(row.last_used_at),
      revokedAt: text(row.revoked_at),
    }];
  });
}

function toActivity(data: unknown): AiActivitySummary {
  const { changes, readSummary } = (typeof data === "object" && data !== null ? data : {}) as { changes?: unknown; readSummary?: unknown };
  return {
    changes: records(changes).flatMap((row) => {
      const id = text(row.id);
      const summary = text(row.summary);
      if (!id || !summary) return [];
      return [{
        id, summary, tokenLabel: text(row.tokenLabel) ?? "A connection", action: text(row.action) ?? "", scope: text(row.scope) ?? "",
        targetKind: text(row.targetKind) ?? "", targetId: text(row.targetId), createdAt: text(row.createdAt) ?? "",
      }];
    }),
    readSummary: records(readSummary).flatMap((row) => {
      const count = Number(row.count);
      if (!Number.isFinite(count) || count < 1) return [];
      return [{ tokenLabel: text(row.tokenLabel) ?? "A connection", action: text(row.action) ?? "", count, lastAt: text(row.lastAt) ?? "" }];
    }),
  };
}

type PlannerClient = Awaited<ReturnType<typeof getAuthenticatedPlannerContext>>["supabase"];

function isMissingFunction(error: { code?: string; message?: string }, name: string) {
  return error.code === "PGRST202" || error.code === "42883" || Boolean(error.message?.includes(name));
}

/** `tokens` is null when the list could not be loaded, which is different from having none. */
async function loadConnections(supabase: PlannerClient): Promise<{ tokens: AiTokenSummary[] | null; v2Unavailable: boolean; unavailable: boolean }> {
  const current = await supabase.rpc("list_ai_tokens");
  if (!current.error) return { tokens: toTokens(current.data), v2Unavailable: false, unavailable: false };
  const v2Unavailable = isMissingFunction(current.error, "list_ai_tokens");
  // Also tried after a brief failure, so tokens stay visible and can still be revoked.
  const original = await supabase.rpc("list_capture_tokens");
  if (!original.error) return { tokens: toTokens(original.data), v2Unavailable, unavailable: false };
  return { tokens: null, v2Unavailable, unavailable: v2Unavailable && isMissingFunction(original.error, "list_capture_tokens") };
}

export default async function PreferencesPage() {
  if (!isSupabaseConfigured()) {
    return (
      <main className="simple-state-page">
        <section className="simple-state-card setup-card">
          <span className="state-mark cloud" aria-hidden="true">⚙</span>
          <p className="section-kicker">PREFERENCES</p>
          <h1>Connect Supabase to save private settings.</h1>
          <p>The settings screen is ready, but it needs an authenticated account before it can store preferences.</p>
          <div className="state-actions"><Link className="primary-button" href="/login">View sign-in screen</Link><Link className="secondary-button" href="/">Return to preview</Link></div>
        </section>
      </main>
    );
  }

  const { supabase, accountId, profile } = await getAuthenticatedPlannerContext();
  if (!profile.onboarding_completed_at) redirect("/onboarding");
  const preferences = await loadPlannerPreferences(supabase, accountId, profile);
  const { data: userData } = await supabase.auth.getUser();
  const accountEmail = userData.user?.email ?? "your signed-in email";
  const access = await getAccessContext();
  const [connections, activity] = await Promise.all([
    loadConnections(supabase),
    supabase.rpc("list_ai_activity", { p_limit: 25 }),
  ]);
  let siteUrl = "https://mylifeosplanner.com";
  try {
    siteUrl = getSiteUrl();
  } catch {
    siteUrl = "https://mylifeosplanner.com";
  }

  return (
    <main className={`preferences-page ${preferences.reducedMotion ? "reduce-motion" : ""}`}>
      <AmbientBackdrop />
      <header className="preferences-hero">
        <Link className="brand" href="/app" aria-label="Return to LIFE OS"><BrandMark /><span><strong>LIFE OS</strong><small>Your calm personal operating system</small></span></Link>
        <p className="section-kicker">YOUR SPACE, YOUR RULES</p>
        <h1>Preferences that support your attention.</h1>
        <p>Set a realistic rhythm, reduce sensory load, and stay fully in control of communication.</p>
      </header>
      <section className="preferences-form" aria-labelledby="appearance-settings-heading">
        <div className="preferences-card admin-entry-card">
          <div><p className="section-kicker">APPEARANCE &amp; SOUND</p><h2 id="appearance-settings-heading">Liquid Glass theme and audio cues.</h2><p>Saved in this browser so switching feels instant across Obsidian Glass, Midnight Aurora, and Warm Frost.</p></div>
          <AppearanceControls />
        </div>
      </section>
      <PreferencesForm preferences={preferences} />
      <section className="preferences-form capture-tokens-section"><CaptureTokensCard initialTokens={connections.tokens} activity={toActivity(activity.error ? null : activity.data)} siteUrl={siteUrl} unavailable={connections.unavailable} v2Unavailable={connections.v2Unavailable} /></section>
      {access.isAdmin && <section className="preferences-form"><div className="preferences-card admin-entry-card"><div><p className="section-kicker">OWNER TOOLS</p><h2>Access control</h2><p>Invite people and pause, resume, or revoke access without deleting their planner data.</p></div><Link className="primary-button" href="/admin/access">Open access control</Link></div></section>}
      <div className="preferences-form privacy-controls-stack"><DataControls accountEmail={accountEmail} /></div>
    </main>
  );
}
