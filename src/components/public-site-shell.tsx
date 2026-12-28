import Link from "next/link";
import type { ReactNode } from "react";
import { AppearanceControls } from "@/components/appearance-provider";
import { BrandMark } from "@/components/icons";
import { AmbientBackdrop } from "@/components/motion-primitives";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

export async function PublicSiteShell({ children }: { children: ReactNode }) {
  let authenticated = false;
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getClaims();
    authenticated = !error && typeof data?.claims?.sub === "string";
  }

  return (
    <div className="public-page-shell">
      <AmbientBackdrop />
      <header className="public-site-header">
        <Link className="brand" href="/" aria-label="LIFE OS home">
          <BrandMark />
          <span><strong>LIFE OS</strong><small>Your calm personal operating system</small></span>
        </Link>
        <nav aria-label="Legal and support">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/support">Support</Link>
          <AppearanceControls compact />
          <Link className="public-sign-in" href={authenticated ? "/app" : "/login"}>{authenticated ? "Open planner" : "Sign in"}</Link>
        </nav>
      </header>
      {children}
      <footer className="public-site-footer">
        <p>© {new Date().getUTCFullYear()} LIFE OS</p>
        <nav aria-label="Footer"><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/support">Support</Link></nav>
      </footer>
    </div>
  );
}
