import { redirect } from "next/navigation";
import { BrandMark } from "@/components/icons";
import { AmbientBackdrop } from "@/components/motion-primitives";
import { OnboardingForm } from "./onboarding-form";
import { getAuthenticatedPlannerContext } from "@/lib/planner-data";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const { profile } = await getAuthenticatedPlannerContext();
  if (profile.onboarding_completed_at) redirect("/app");
  return <main className="onboarding-page"><AmbientBackdrop /><header className="onboarding-hero"><BrandMark /><p className="section-kicker">WELCOME TO MASTER PLANNER</p><h1>Build a system that works with your attention.</h1><p>Three small choices. No complicated setup. We will begin with one clear day.</p></header><OnboardingForm defaultName={profile.display_name ?? ""} defaultTimezone={profile.timezone === "UTC" ? "Africa/Cairo" : profile.timezone} /></main>;
}
