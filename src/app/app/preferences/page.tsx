import Link from "next/link";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getAuthenticatedPlannerContext } from "@/lib/planner-data";
import { loadPlannerPreferences } from "@/lib/preferences-data";
import { AppearanceControls } from "@/components/appearance-provider";
import { BrandMark } from "@/components/icons";
import { AmbientBackdrop } from "@/components/motion-primitives";
import type { CaptureTokenSummary } from "./actions";
import { CaptureTokensCard } from "./capture-tokens-card";
import { DataControls } from "./data-controls";
import { PreferencesForm } from "./preferences-form";
import { getAccessContext } from "@/lib/access-control";
import { getSiteUrl } from "@/lib/site-url";

export const dynamic = "force-dynamic";

function toCaptureTokens(rows: unknown): CaptureTokenSummary[] {
  if (!Array.isArray(rows)) return [];
  const text = (value: unknown) => (typeof value === "string" && value ? value : null);
  return rows.flatMap((row: Record<string, unknown> | null) => {
    const id = text(row?.id);
    if (!row || !id) return [];
    return [{
      id,
      label: text(row.label) ?? "Unnamed token",
      tokenPrefix: text(row.token_prefix) ?? "los_cap_",
      createdAt: text(row.created_at) ?? "",
      lastUsedAt: text(row.last_used_at),
      revokedAt: text(row.revoked_at),
    }];
  });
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
  // An error here, such as a database without the capture migration, only switches the card to its notice.
  const { data: tokenRows, error: tokenError } = await supabase.rpc("list_capture_tokens");
  const captureTokens = toCaptureTokens(tokenRows);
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
      <section className="preferences-form capture-tokens-section"><CaptureTokensCard initialTokens={captureTokens} siteUrl={siteUrl} unavailable={Boolean(tokenError)} /></section>
      {access.isAdmin && <section className="preferences-form"><div className="preferences-card admin-entry-card"><div><p className="section-kicker">OWNER TOOLS</p><h2>Access control</h2><p>Invite people and pause, resume, or revoke access without deleting their planner data.</p></div><Link className="primary-button" href="/admin/access">Open access control</Link></div></section>}
      <div className="preferences-form privacy-controls-stack"><DataControls accountEmail={accountEmail} /></div>
    </main>
  );
}
