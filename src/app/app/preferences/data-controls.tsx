"use client";

import Link from "next/link";
import { useActionState } from "react";
import { deleteOwnAccount, type DeleteAccountState } from "./actions";

const initialState: DeleteAccountState = { status: "idle", message: "" };

export function DataControls({ accountEmail }: { accountEmail: string }) {
  const [state, action, pending] = useActionState(deleteOwnAccount, initialState);

  return (
    <>
      <section className="preferences-card data-controls-card" id="privacy-and-data" aria-labelledby="privacy-data-heading">
        <div className="preferences-card-heading">
          <span aria-hidden="true">05</span>
          <div><p className="section-kicker">PRIVACY &amp; DATA</p><h2 id="privacy-data-heading">Keep control of what is yours.</h2><p>Download a readable account archive, get help privately, or review how LIFE OS handles your data.</p></div>
        </div>
        <div className="data-action-grid">
          <article><span aria-hidden="true">⇩</span><div><h3>Download your data</h3><p>A private JSON archive of your profile, preferences, and every planner hub.</p></div><a className="secondary-button" href="/api/account/export" download>Download export</a></article>
          <article><span aria-hidden="true">?</span><div><h3>Private support</h3><p>Send an account-bound request without pasting planner content into email.</p></div><Link className="secondary-button" href="/support">Open support</Link></article>
        </div>
        <nav className="data-policy-links" aria-label="Privacy documents"><Link href="/privacy">Privacy notice</Link><Link href="/terms">Terms of use</Link></nav>
      </section>

      <section className="preferences-card danger-card" aria-labelledby="delete-account-heading">
        <div className="preferences-card-heading">
          <span aria-hidden="true">06</span>
          <div><p className="section-kicker">DANGER ZONE</p><h2 id="delete-account-heading">Delete this LIFE OS account.</h2><p>This immediately removes your sign-in identity and all planner records. It cannot be undone.</p></div>
        </div>
        <div className="danger-export-reminder" role="note"><strong>Download first if you may need anything later.</strong><span>Your export link is directly above. Deleted data cannot be recovered through LIFE OS.</span></div>
        <form action={action} className="delete-account-form">
          <label><span>Signed-in email</span><small>Enter {accountEmail}</small><input name="email" type="email" autoComplete="email" required /></label>
          <label><span>Confirmation phrase</span><small>Type DELETE MY LIFE OS DATA</small><input name="phrase" autoComplete="off" spellCheck={false} required /></label>
          <label className="delete-acknowledgement"><input name="acknowledged" type="checkbox" required /><span>I understand that my account and planner data will be deleted immediately and permanently.</span></label>
          {state.message && <p className={`preferences-message ${state.status}`} role="alert">{state.message}</p>}
          <button className="delete-account-button" type="submit" disabled={pending}>{pending ? "Deleting account…" : "Permanently delete account"}</button>
        </form>
      </section>
    </>
  );
}
