import type { Metadata } from "next";
import Link from "next/link";
import { PublicSiteShell } from "@/components/public-site-shell";

export const metadata: Metadata = { title: "Terms · LIFE OS", description: "Terms for using LIFE OS on the web and the MyLifeOS app for iOS." };

export default function TermsPage() {
  return (
    <PublicSiteShell>
      <main className="public-content-page legal-page">
        <header className="public-page-hero"><p className="section-kicker">TERMS</p><h1>Clear expectations, without the fine-print fog.</h1><p>Effective 31 December 2026. These terms apply to LIFE OS on the web at mylifeosplanner.com and to the MyLifeOS app for iOS.</p></header>
        <article className="legal-document">
          <section><h2>1. The service</h2><p>LIFE OS is a personal planning and organization service operated by Ahmed Khalaf. It is available on the web at mylifeosplanner.com and through the MyLifeOS app for iOS. Both use the same account and planner, and “LIFE OS” in these terms means both. LIFE OS is in public beta and may change as features are tested and improved. These terms and the <Link href="/privacy">Privacy Notice</Link> form the agreement for your use of the service.</p></section>
          <section><h2>2. Eligibility and accounts</h2><p>You must be at least 16 and legally able to accept these terms. LIFE OS is open to new accounts and free during the public beta, with no payment method required. We may pause new registrations, or restrict accounts that abuse the service.</p><p>You can sign in with Apple, Google, or a secure link or code sent to your email. Keep your Apple, Google, and email accounts secure, use only your own sign-in links and codes, and notify <Link href="/support">Support</Link> if you suspect unauthorized access. You are responsible for activity performed through your authenticated session.</p></section>
          <section><h2>3. Your content</h2><p>You retain ownership of the content you add. You grant LIFE OS the limited permission needed to store, process, display, back up, and transmit that content solely to operate and secure the service. You can export or delete your data through Preferences.</p></section>
          <section><h2>4. Acceptable use</h2><p>Do not use LIFE OS to break the law, harm others, probe or bypass security, distribute malware, overload the service, access another person&apos;s account, or store content you do not have the right to use.</p><p>You may connect AI assistants, Shortcuts, and other tools to your own planner with the AI and Capture connections you create in Preferences. Keep their tokens private and grant only the permissions you need; you are responsible for what your connections do. Any other automated access is prohibited unless we expressly authorize it.</p></section>
          <section><h2>5. Personal organization—not professional advice</h2><p>LIFE OS does not provide medical, mental-health, legal, tax, financial, or investment advice. The Health and Money hubs are manual personal logs: they hold only what you or a connection you authorize enters. They do not sync with Apple HealthKit, connect to banks or payment accounts, diagnose conditions, monitor emergencies, verify balances, or replace a qualified professional.</p><p>If you may be in danger or need urgent care, contact local emergency services.</p></section>
          <section><h2>6. Beta availability</h2><p>The public beta is provided on an as-available basis. We work to preserve data and continuity, but features may contain errors or be changed, suspended, or removed. Export important data regularly. To the maximum extent permitted by law, LIFE OS is provided without implied warranties of uninterrupted availability, fitness for a particular purpose, or error-free operation.</p></section>
          <section><h2>7. Suspension and termination</h2><p>We may restrict access when reasonably necessary to protect users, investigate abuse, comply with law, or secure the service. You may stop using LIFE OS at any time and may permanently delete your account yourself from Preferences, on the web or in MyLifeOS for iOS. Account deletion is immediate and irreversible, so export anything you want to keep first.</p></section>
          <section><h2>8. Liability</h2><p>To the maximum extent permitted by applicable law, the operator is not liable for indirect, incidental, special, consequential, or punitive loss arising from use of LIFE OS. Nothing in these terms excludes rights or liability that cannot legally be excluded.</p></section>
          <section><h2>9. Changes and future paid plans</h2><p>Material term changes will be dated and communicated when appropriate.</p><p>LIFE OS is free during the public beta, and there is nothing to buy on the web or in the iOS app. If paid plans are introduced later, their price and terms will be shown first, and no charge will begin without your explicit agreement.</p></section>
          <section><h2>10. Contact</h2><p>Questions, complaints, and legal or privacy requests can be sent to Ahmed Khalaf through <Link href="/support">LIFE OS Support</Link>. Signed-in requests are tied to your account so you do not need to copy private planner content into email.</p></section>
        </article>
      </main>
    </PublicSiteShell>
  );
}
