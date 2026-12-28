import Link from "next/link";

export default function AuthCodeErrorPage() {
  return (
    <main className="simple-state-page">
      <section className="simple-state-card">
        <span className="state-mark" aria-hidden="true">!</span>
        <p className="section-kicker">SIGN-IN LINK</p>
        <h1>That link could not be verified.</h1>
        <p>It may have expired or already been used. Request a fresh link and try again.</p>
        <Link className="primary-button" href="/login">Return to sign in</Link>
      </section>
    </main>
  );
}
