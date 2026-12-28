import type { Metadata } from "next";
import Link from "next/link";
import { PublicSiteShell } from "@/components/public-site-shell";

export const metadata: Metadata = { title: "Privacy · LIFE OS", description: "How LIFE OS collects, uses, protects, exports, and deletes personal data." };

export default function PrivacyPage() {
  return (
    <PublicSiteShell>
      <main className="public-content-page legal-page">
        <header className="public-page-hero"><p className="section-kicker">PRIVACY</p><h1>Your planner is personal. Its data should stay that way.</h1><p>Effective 7 October 2026. This notice describes the LIFE OS private beta at mylifeosplanner.com.</p></header>
        <article className="legal-document">
          <section><h2>1. What we collect</h2><p>We store the account information needed to provide LIFE OS, including your email address, profile name, timezone, preferences, consent choices, and the planner content you choose to add. Planner content may include Inbox captures, GTD contexts and delegation details, tasks, projects, reference notes, goals, routines, learning notes, reflections, money records, health observations, shopping items, recipes, and watchlists.</p><p>We also keep limited operational information needed for security and delivery, such as authentication events, support requests, notification status, import status, and error or abuse-prevention signals. Cloudflare Turnstile may process device and network signals to distinguish people from automated abuse.</p></section>
          <section><h2>2. Why we use it</h2><p>We use your data only to authenticate you, provide and secure your private planner, preserve your preferences, deliver communications you explicitly request, answer support requests, prevent abuse, diagnose failures, and meet legal obligations. LIFE OS does not sell personal data, build advertising profiles, or use private planner content for targeted advertising.</p></section>
          <section><h2>3. Sensitive planner content</h2><p>Daily Journal and Reflection, health, and money hubs can contain especially sensitive information. These features are optional and intended for personal organization. Journal content stays inside your private account data and is not placed in reminder emails, application URLs, or browser storage. LIFE OS does not provide medical diagnosis, treatment, investment advice, or emergency services. Avoid storing information you do not need in the planner.</p></section>
          <section><h2>4. Storage and service providers</h2><p>LIFE OS uses Vercel for application hosting, Supabase for authentication and account-scoped database storage, Resend for transactional authentication email, and Cloudflare Turnstile for abuse prevention. These providers process data only to operate their respective services and under their own privacy and security terms.</p></section>
          <section><h2>5. Account separation and security</h2><p>Every planner record is tied to an account and protected by database row-level security. Authentication uses short-lived, single-use email links. We use encrypted HTTPS connections, restricted service credentials, rate limits, and account-bound database workflows. No internet service can guarantee absolute security, so please report suspected access issues through <Link href="/support">Support</Link>.</p></section>
          <section><h2>6. Email choices</h2><p>Transactional authentication and security messages are necessary to access the service. Optional reminder email is off by default and requires an explicit opt-in. You can withdraw reminder consent in Preferences; doing so does not disable essential authentication or security email.</p></section>
          <section><h2>7. Retention, export, and deletion</h2><p>We retain active account data while you use LIFE OS. You can download a machine-readable JSON copy from Preferences at any time. Self-service account deletion removes the authentication identity and active planner records immediately and cannot be undone. Infrastructure backups may retain encrypted copies for a limited provider-defined recovery period; those copies are not used as active accounts and expire through the provider&apos;s normal retention cycle.</p></section>
          <section><h2>8. Your choices</h2><p>You may correct profile information, change optional communication choices, export your data, submit a privacy request, or delete your account. Depending on where you live, additional legal rights may apply. Use <Link href="/support">the private support form</Link> to make an access, correction, restriction, or privacy request.</p></section>
          <section><h2>9. Children</h2><p>LIFE OS is not directed to children under 16. Do not create an account for a child or submit a child&apos;s personal information without a lawful basis and appropriate guardian authorization.</p></section>
          <section><h2>10. Changes</h2><p>Material changes will be dated here and, when appropriate, communicated inside LIFE OS or by account email. Continued use after a material update means the updated notice applies prospectively.</p></section>
        </article>
      </main>
    </PublicSiteShell>
  );
}
