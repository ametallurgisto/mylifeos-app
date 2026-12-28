import type { Metadata } from "next";
import Link from "next/link";
import { PublicSiteShell } from "@/components/public-site-shell";

export const metadata: Metadata = { title: "Terms · LIFE OS", description: "Terms for using the LIFE OS private beta." };

export default function TermsPage() {
  return (
    <PublicSiteShell>
      <main className="public-content-page legal-page">
        <header className="public-page-hero"><p className="section-kicker">TERMS</p><h1>Clear expectations, without the fine-print fog.</h1><p>Effective 7 October 2026. These terms apply to the LIFE OS private beta at mylifeosplanner.com.</p></header>
        <article className="legal-document">
          <section><h2>1. The service</h2><p>LIFE OS is a personal planning and organization service operated by the owner of mylifeosplanner.com. The private beta may change as features are tested and improved. These terms and the <Link href="/privacy">Privacy Notice</Link> form the agreement for your use of the service.</p></section>
          <section><h2>2. Eligibility and accounts</h2><p>You must be at least 16 and legally able to accept these terms. Private-beta access is invitation-only. Keep access to your email account secure, use only your own sign-in links, and notify <Link href="/support">Support</Link> if you suspect unauthorized access. You are responsible for activity performed through your authenticated session.</p></section>
          <section><h2>3. Your content</h2><p>You retain ownership of the content you add. You grant LIFE OS the limited permission needed to store, process, display, back up, and transmit that content solely to operate and secure the service. You can export or delete your data through Preferences.</p></section>
          <section><h2>4. Acceptable use</h2><p>Do not use LIFE OS to break the law, harm others, probe or bypass security, distribute malware, overload the service, access another person&apos;s account, or store content you do not have the right to use. Automated access is prohibited unless expressly authorized.</p></section>
          <section><h2>5. Personal organization—not professional advice</h2><p>LIFE OS does not provide medical, mental-health, legal, tax, financial, or investment advice. Health and money features organize information you enter; they do not diagnose conditions, monitor emergencies, verify account balances, or replace a qualified professional. If you may be in danger or need urgent care, contact local emergency services.</p></section>
          <section><h2>6. Beta availability</h2><p>The private beta is provided on an as-available basis. We work to preserve data and continuity, but features may contain errors or be changed, suspended, or removed. Export important data regularly. To the maximum extent permitted by law, LIFE OS is provided without implied warranties of uninterrupted availability, fitness for a particular purpose, or error-free operation.</p></section>
          <section><h2>7. Suspension and termination</h2><p>We may restrict access when reasonably necessary to protect users, investigate abuse, comply with law, or secure the service. You may stop using LIFE OS at any time and may permanently delete your account from Preferences. Account deletion is immediate and irreversible.</p></section>
          <section><h2>8. Liability</h2><p>To the maximum extent permitted by applicable law, the operator is not liable for indirect, incidental, special, consequential, or punitive loss arising from use of the private beta. Nothing in these terms excludes rights or liability that cannot legally be excluded.</p></section>
          <section><h2>9. Changes and paid plans</h2><p>Material term changes will be dated and communicated when appropriate. No paid plan or recurring charge begins without clear pricing and your explicit agreement at the time of purchase. Commercial terms, refund rules, and the contracting business identity will be shown before any paid public offer is accepted.</p></section>
          <section><h2>10. Contact</h2><p>Questions, complaints, and legal or privacy requests can be submitted through <Link href="/support">LIFE OS Support</Link>. Signed-in requests are tied to your account so you do not need to copy private planner content into email.</p></section>
        </article>
      </main>
    </PublicSiteShell>
  );
}
