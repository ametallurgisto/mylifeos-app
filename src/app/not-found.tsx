import Link from "next/link";

export default function NotFound() {
  return (
    <main className="simple-state-page">
      <section className="simple-state-card">
        <span className="state-mark cloud" aria-hidden="true">?</span>
        <p className="section-kicker">PAGE NOT FOUND</p>
        <h1>This path is not part of your planner.</h1>
        <p>Nothing was deleted or changed. Return to the preview or open your private planner.</p>
        <div className="state-actions"><Link className="primary-button" href="/">Open preview</Link><Link className="secondary-button" href="/app">Open my planner</Link></div>
      </section>
    </main>
  );
}

