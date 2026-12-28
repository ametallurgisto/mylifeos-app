import type { Metadata } from "next";
import Link from "next/link";
import { PublicSiteShell } from "@/components/public-site-shell";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { SupportForm } from "./support-form";

export const metadata: Metadata = { title: "Support · LIFE OS", description: "Help, privacy requests, and account support for LIFE OS." };
export const dynamic = "force-dynamic";

export default async function SupportPage() {
  let authenticated = false;
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getClaims();
    authenticated = !error && typeof data?.claims?.sub === "string";
  }

  return (
    <PublicSiteShell>
      <main className="public-content-page">
        <header className="public-page-hero"><p className="section-kicker">SUPPORT</p><h1>Help without another maze.</h1><p>Start with the common answers below. Signed-in members can send a private request directly to the LIFE OS support queue.</p></header>
        <div className="public-two-column">
          <section className="public-copy-card"><h2>Quick answers</h2><details><summary>I cannot find my sign-in email.</summary><p>Check spam and promotions, wait one minute, then request one fresh link. Use only the newest link; every link is single-use.</p></details><details><summary>A sign-in link says it cannot be verified.</summary><p>The link may have expired or already been opened. Return to sign in and request a new one rather than retrying the old link.</p></details><details><summary>How do I download or delete my data?</summary><p>Open Preferences, then use Privacy &amp; data. Export creates a private JSON download. Account deletion is immediate and irreversible after you type the confirmation phrase.</p></details><details><summary>Is LIFE OS medical or financial advice?</summary><p>No. Health and money tools are personal organization aids only. They do not diagnose, treat, prescribe, or replace professional advice.</p></details></section>
          <section className="public-copy-card support-contact"><p className="section-kicker">PRIVATE REQUEST</p><h2>{authenticated ? "Tell us what happened." : "Sign in to contact support."}</h2>{authenticated ? <SupportForm /> : <><p>Signing in keeps your request tied to the correct private account without asking you to paste personal planner data into email.</p><Link className="primary-button" href="/login?next=/support">Sign in securely</Link></>}</section>
        </div>
      </main>
    </PublicSiteShell>
  );
}
