import Link from "next/link";
import { AmbientBackdrop } from "@/components/motion-primitives";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { isAppleAuthEnabled, isPublicRegistrationEnabled } from "@/lib/registration";
import { getTurnstileSiteKey, isCaptchaRequired } from "@/lib/captcha";
import { AuthForm } from "./auth-form";

export default function LoginPage() {
  return (
    <main className="auth-page">
      <AmbientBackdrop />
      <section className="auth-story" aria-labelledby="auth-story-heading">
        <p className="section-kicker light">A GENTLER DAILY SYSTEM</p>
        <h2 id="auth-story-heading">One place to catch the scattered pieces.</h2>
        <p>Three priorities, visible capacity, low-energy options, and permission to start fresh.</p>
        <ul><li>Capture before you organize</li><li>Focus on one clear next step</li><li>Return without shame after disruption</li></ul>
        <Link href="/">Preview the planner <span aria-hidden="true">→</span></Link>
      </section>
      <AuthForm
        configured={isSupabaseConfigured()}
        googleEnabled={process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true"}
        appleEnabled={isAppleAuthEnabled()}
        registrationOpen={isPublicRegistrationEnabled()}
        captchaRequired={isCaptchaRequired()}
        turnstileSiteKey={getTurnstileSiteKey()}
      />
    </main>
  );
}
