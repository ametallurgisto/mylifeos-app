import Link from "next/link";
import { BrandMark } from "@/components/icons";
import { requireAdmin } from "@/lib/access-control";
import { changeAccessStatus } from "./actions";
import { InviteForm } from "./invite-form";
import { ResendInvitationControl } from "./resend-invitation-control";

export const dynamic = "force-dynamic";

type Grant = {
  id: string; email: string; user_id: string | null; status: "invited" | "active" | "paused" | "revoked";
  invited_at: string; accepted_at: string | null; paused_at: string | null; revoked_at: string | null;
  last_invited_at: string; invite_count: number; is_admin: boolean;
};
type Audit = { id: string; actor_email: string | null; target_email: string; action: string; previous_status: string | null; new_status: string | null; created_at: string };

const formatDate = (value: string | null) => value ? new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "—";
const actionLabels: Record<string, string> = {
  invite_created: "Invitation created", invite_resent: "Invitation resent", invite_sent: "Email sent",
  invite_delivery_failed: "Email delivery failed", invite_accepted: "Invitation accepted",
  access_paused: "Access paused", access_resumed: "Access resumed", access_revoked: "Access revoked",
};

export default async function AccessAdminPage() {
  const { supabase } = await requireAdmin();
  const [{ data: grantData, error: grantError }, { data: auditData }] = await Promise.all([
    supabase.rpc("admin_list_access_grants"),
    supabase.rpc("admin_list_access_audit", { p_limit: 40 }),
  ]);
  if (grantError) throw new Error("The access registry could not be loaded.");
  const grants = (grantData ?? []) as Grant[];
  const audit = (auditData ?? []) as Audit[];

  return (
    <main className="admin-access-page">
      <header className="admin-access-hero">
        <Link className="brand" href="/app"><BrandMark /><span><strong>LIFE OS</strong><small>Owner control center</small></span></Link>
        <div><p className="section-kicker">ACCESS ADMINISTRATION</p><h1>Manage people using LIFE OS.</h1><p>Review direct invitations, pause access without erasing someone&apos;s planner, or revoke access while preserving the account record.</p></div>
      </header>

      <section className="admin-card invite-card" aria-labelledby="invite-heading">
        <div><p className="section-kicker">DIRECT INVITE</p><h2 id="invite-heading">Invite someone directly.</h2><p>They receive a single-use sign-in email. Public Google sign-in also remains available during the free beta.</p></div>
        <InviteForm />
      </section>

      <section className="admin-card" aria-labelledby="people-heading">
        <div className="admin-card-heading"><div><p className="section-kicker">ACCESS DIRECTORY</p><h2 id="people-heading">People and invitations</h2></div><span>{grants.length} record{grants.length === 1 ? "" : "s"}</span></div>
        <div className="access-list">
          {grants.map((grant) => (
            <article className="access-row" key={grant.id}>
              <div className="access-person"><strong>{grant.email}</strong><small>{grant.is_admin ? "Owner administrator" : grant.user_id ? `Accepted ${formatDate(grant.accepted_at)}` : `Invited ${formatDate(grant.invited_at)}`}</small></div>
              <span className={`access-badge ${grant.status}`}>{grant.status}</span>
              <div className="access-actions">
                {grant.is_admin ? <span className="owner-lock">Protected</span> : <>
                  {grant.status === "invited" && <>
                    <ResendInvitationControl email={grant.email} />
                    <form action={changeAccessStatus}><input type="hidden" name="grantId" value={grant.id} /><input type="hidden" name="status" value="revoked" /><button className="danger-link" type="submit">Cancel</button></form>
                  </>}
                  {grant.status === "active" && <form action={changeAccessStatus}><input type="hidden" name="grantId" value={grant.id} /><input type="hidden" name="status" value="paused" /><button type="submit">Pause</button></form>}
                  {grant.status === "paused" && <>
                    <form action={changeAccessStatus}><input type="hidden" name="grantId" value={grant.id} /><input type="hidden" name="status" value="active" /><button type="submit">Resume</button></form>
                    <form action={changeAccessStatus}><input type="hidden" name="grantId" value={grant.id} /><input type="hidden" name="status" value="revoked" /><button className="danger-link" type="submit">Revoke</button></form>
                  </>}
                  {grant.status === "revoked" && grant.user_id && <form action={changeAccessStatus}><input type="hidden" name="grantId" value={grant.id} /><input type="hidden" name="status" value="active" /><button type="submit">Restore</button></form>}
                  {grant.status === "revoked" && !grant.user_id && <ResendInvitationControl email={grant.email} label="Invite again" operation="invite" />}
                </>}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="admin-card" aria-labelledby="audit-heading">
        <div className="admin-card-heading"><div><p className="section-kicker">AUDIT TRAIL</p><h2 id="audit-heading">Recent access activity</h2></div></div>
        <div className="audit-list">{audit.length ? audit.map((entry) => <article key={entry.id}><div><strong>{actionLabels[entry.action] ?? entry.action}</strong><span>{entry.target_email}</span></div><small>{formatDate(entry.created_at)} · by {entry.actor_email ?? "system"}</small></article>) : <p>No access changes yet.</p>}</div>
      </section>
      <div className="admin-footer-actions"><Link className="secondary-button" href="/app/preferences">← Preferences</Link><Link className="primary-button" href="/app">Open planner</Link></div>
    </main>
  );
}
