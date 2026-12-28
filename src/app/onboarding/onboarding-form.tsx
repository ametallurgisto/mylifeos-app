"use client";

import { useActionState } from "react";
import { completeOnboarding, type OnboardingState } from "./actions";

const initialState: OnboardingState = { error: "" };

export function OnboardingForm({ defaultName, defaultTimezone }: { defaultName: string; defaultTimezone: string }) {
  const [state, action, pending] = useActionState(completeOnboarding, initialState);
  return (
    <form action={action} className="onboarding-form">
      <section className="onboarding-step">
        <span>01</span><div><p className="section-kicker">MAKE IT YOURS</p><h2>How should the planner meet you?</h2><p>Only the essentials. You can change everything later.</p></div>
        <label>What should we call you?<input name="displayName" defaultValue={defaultName} autoComplete="name" required maxLength={80} placeholder="Your preferred name" /></label>
        <label>Your timezone<select name="timezone" defaultValue={defaultTimezone}><option value="Africa/Cairo">Cairo</option><option value="Asia/Dubai">Dubai</option><option value="Europe/London">London</option><option value="Europe/Paris">Central Europe</option><option value="America/New_York">New York</option><option value="America/Los_Angeles">Los Angeles</option><option value="UTC">UTC</option></select></label>
      </section>
      <section className="onboarding-step">
        <span>02</span><div><p className="section-kicker">PROTECT CAPACITY</p><h2>Plan for a realistic day.</h2><p>This is usable focus time—not every minute you are awake.</p></div>
        <label>Daily planning capacity<select name="dailyCapacityMinutes" defaultValue="360"><option value="180">3 hours — lighter days</option><option value="240">4 hours — gentle structure</option><option value="360">6 hours — balanced</option><option value="480">8 hours — fuller days</option></select></label>
        <label>Week starts on<select name="weekStartsOn" defaultValue="1"><option value="0">Sunday</option><option value="1">Monday</option><option value="2">Tuesday</option><option value="3">Wednesday</option><option value="4">Thursday</option><option value="5">Friday</option><option value="6">Saturday</option></select></label>
      </section>
      <section className="onboarding-step">
        <span>03</span><div><p className="section-kicker">CHOOSE SUPPORT</p><h2>Use guidance without pressure.</h2><p>The planner can reduce decisions and motion when you need it.</p></div>
        <label className="choice-row"><input type="checkbox" name="guidedMode" defaultChecked /><span><strong>Guided mode</strong><small>Show the next clear action and gentle prompts.</small></span></label>
        <label className="choice-row"><input type="checkbox" name="reducedMotion" /><span><strong>Reduce motion</strong><small>Keep transitions quiet and minimal.</small></span></label>
      </section>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      <button className="primary-button onboarding-submit" type="submit" disabled={pending}>{pending ? "Creating your calm workspace…" : "Enter my planner →"}</button>
      <p className="onboarding-footnote">No streak penalties. No productivity score. Start fresh whenever you need.</p>
    </form>
  );
}
