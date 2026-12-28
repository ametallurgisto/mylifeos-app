import Link from "next/link";
import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/access-control";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/login/actions";

export const dynamic = "force-dynamic";

export default async function AccessPage() {
  const context = await getAccessContext();
  if (context.status === "signed_out") redirect("/login");
  if (context.status === "active") redirect("/app");

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const invited = context.status === "invited";

  return (
    <main className="simple-state-page access-state-page">
      <section className="simple-state-card access-state-card">
        <span className="state-mark" aria-hidden="true">{invited ? "✉" : context.status === "paused" ? "Ⅱ" : "×"}</span>
        <p className="section-kicker">ACCOUNT ACCESS</p>
        <h1>{invited ? "Your invitation is waiting." : context.status === "paused" ? "Your access is paused." : "Your access has ended."}</h1>
        <p>{invited
          ? "Open the newest invitation email to finish activation. If you already used it, sign out and request a fresh link."
          : "Your LIFE OS data has not been deleted. Contact support if you believe this status should be changed."}</p>
        <p className="access-account">Signed in as <strong>{data.user?.email ?? "this account"}</strong></p>
        <div className="state-actions">
          <Link className="secondary-button" href="/support">Contact support</Link>
          <form action={signOut}><button className="primary-button" type="submit">Sign out</button></form>
        </div>
      </section>
    </main>
  );
}
