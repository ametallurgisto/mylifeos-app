import Link from "next/link";
import { redirect } from "next/navigation";
import { TodayExperience } from "@/components/today-experience";
import { getAuthenticatedPlannerContext } from "@/lib/planner-data";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";

export default async function PlannerAppPage() {
  if (!isSupabaseConfigured()) {
    return (
      <main className="simple-state-page">
        <section className="simple-state-card setup-card">
          <span className="state-mark cloud" aria-hidden="true">↗</span>
          <p className="section-kicker">CLOUD FOUNDATION READY</p>
          <h1>Connect Supabase to activate private accounts.</h1>
          <p>The authentication, session, and cloud repository code is installed. The application needs a Supabase project URL and publishable key before real accounts can sign in.</p>
          <div className="state-actions"><Link className="primary-button" href="/login">View sign-in screen</Link><Link className="secondary-button" href="/">Return to preview</Link></div>
        </section>
      </main>
    );
  }

  const { repository, profile } = await getAuthenticatedPlannerContext();
  if (!profile.onboarding_completed_at) redirect("/onboarding");
  const snapshot = await repository.getToday();
  return <TodayExperience initialSnapshot={snapshot} cloudMode />;
}
