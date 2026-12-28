"use client";

import { useActionState, useState } from "react";
import type { PlannerPreferences } from "@/domain/preferences";
import { savePreferences, type PreferencesState } from "./actions";

const initialState: PreferencesState = { status: "idle", message: "" };

export function PreferencesForm({ preferences }: { preferences: PlannerPreferences }) {
  const [state, action, pending] = useActionState(savePreferences, initialState);
  const [emailEnabled, setEmailEnabled] = useState(preferences.emailOptIn);
  const standardCapacities = [180, 240, 360, 480, 600];

  return (
    <form action={action} className="preferences-form">
      <section className="preferences-card" aria-labelledby="profile-settings-heading">
        <div className="preferences-card-heading">
          <span aria-hidden="true">01</span>
          <div><p className="section-kicker">PROFILE</p><h2 id="profile-settings-heading">Make it feel like yours.</h2><p>Your name and timezone shape dates, greetings, and future reminders.</p></div>
        </div>
        <div className="preferences-fields two-column">
          <label><span>What should we call you?</span><input name="displayName" defaultValue={preferences.displayName} autoComplete="name" required maxLength={80} /></label>
          <label><span>Timezone</span><input name="timezone" defaultValue={preferences.timezone} list="timezone-options" required maxLength={80} spellCheck={false} /><datalist id="timezone-options"><option value="Africa/Cairo" /><option value="Asia/Dubai" /><option value="Europe/London" /><option value="Europe/Paris" /><option value="America/New_York" /><option value="America/Los_Angeles" /><option value="UTC" /></datalist></label>
        </div>
      </section>

      <section className="preferences-card" aria-labelledby="planning-settings-heading">
        <div className="preferences-card-heading">
          <span aria-hidden="true">02</span>
          <div><p className="section-kicker">PLANNING RHYTHM</p><h2 id="planning-settings-heading">Protect a realistic day.</h2><p>Capacity means usable planning time—not every hour you are awake.</p></div>
        </div>
        <div className="preferences-fields two-column">
          <label><span>Daily planning capacity</span><select name="dailyCapacityMinutes" defaultValue={String(preferences.dailyCapacityMinutes)}>{!standardCapacities.includes(preferences.dailyCapacityMinutes) && <option value={preferences.dailyCapacityMinutes}>{preferences.dailyCapacityMinutes} minutes — current choice</option>}<option value="180">3 hours — lighter days</option><option value="240">4 hours — gentle structure</option><option value="360">6 hours — balanced</option><option value="480">8 hours — fuller days</option><option value="600">10 hours — extended days</option></select></label>
          <label><span>Week starts on</span><select name="weekStartsOn" defaultValue={String(preferences.weekStartsOn)}><option value="0">Sunday</option><option value="1">Monday</option><option value="2">Tuesday</option><option value="3">Wednesday</option><option value="4">Thursday</option><option value="5">Friday</option><option value="6">Saturday</option></select></label>
        </div>
      </section>

      <section className="preferences-card" aria-labelledby="support-settings-heading">
        <div className="preferences-card-heading">
          <span aria-hidden="true">03</span>
          <div><p className="section-kicker">SUPPORT STYLE</p><h2 id="support-settings-heading">Choose how LIFE OS guides you.</h2><p>Both choices can be changed whenever your needs change.</p></div>
        </div>
        <div className="preferences-choice-grid">
          <label className="preferences-choice"><input type="checkbox" name="guidedMode" defaultChecked={preferences.guidedMode} /><span><strong>Guided mode</strong><small>Keep the next clear step visible and reduce decision load.</small></span></label>
          <label className="preferences-choice"><input type="checkbox" name="reducedMotion" defaultChecked={preferences.reducedMotion} /><span><strong>Reduce motion</strong><small>Minimize transitions and animation throughout the planner.</small></span></label>
        </div>
      </section>

      <section className="preferences-card reminder-card" aria-labelledby="reminder-settings-heading">
        <div className="preferences-card-heading">
          <span aria-hidden="true">04</span>
          <div><p className="section-kicker">EMAIL REMINDERS</p><h2 id="reminder-settings-heading">Ask for a gentle prompt.</h2><p>Off by default. You choose if and when LIFE OS may email you.</p></div>
        </div>
        <label className="email-consent-row">
          <input type="checkbox" name="emailOptIn" checked={emailEnabled} onChange={(event) => setEmailEnabled(event.target.checked)} />
          <span><strong>Email me a private attention summary</strong><small>General counts and planning prompts only—never task titles, journal entries, health, or money details.</small></span>
          <b>{emailEnabled ? "CONSENT ON" : "OFF"}</b>
        </label>

        {!emailEnabled && <><input type="hidden" name="reminderFrequency" value={preferences.reminderFrequency} /><input type="hidden" name="reminderTime" value={preferences.reminderTime} /><input type="hidden" name="quietHoursStart" value={preferences.quietHoursStart} /><input type="hidden" name="quietHoursEnd" value={preferences.quietHoursEnd} /></>}
        <fieldset className="reminder-options" disabled={!emailEnabled}>
          <legend className="sr-only">Email reminder schedule</legend>
          <label><span>Frequency</span><select name="reminderFrequency" defaultValue={preferences.reminderFrequency}><option value="daily">Daily</option><option value="weekly">Weekly — Monday</option></select></label>
          <label><span>Send time</span><input type="time" name="reminderTime" defaultValue={preferences.reminderTime} required /></label>
          <label><span>Quiet hours start</span><input type="time" name="quietHoursStart" defaultValue={preferences.quietHoursStart} /></label>
          <label><span>Quiet hours end</span><input type="time" name="quietHoursEnd" defaultValue={preferences.quietHoursEnd} /></label>
        </fieldset>
        <div className="delivery-notice" role="note"><span aria-hidden="true">i</span><p><strong>Consent is ready; delivery is not active yet.</strong> Saving “on” records your permission and schedule. No email will be sent until the delivery service is connected and verified.</p></div>
      </section>

      {state.message && <p className={`preferences-message ${state.status}`} role={state.status === "error" ? "alert" : "status"}>{state.message}</p>}
      <div className="preferences-actions"><a className="secondary-button" href="/app">← Back to planner</a><button className="primary-button" type="submit" disabled={pending}>{pending ? "Saving safely…" : "Save preferences"}</button></div>
    </form>
  );
}
