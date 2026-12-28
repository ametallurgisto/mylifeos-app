"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("Planner view failed", { digest: error.digest });
  }, [error.digest]);

  return (
    <main className="simple-state-page">
      <section className="simple-state-card" role="alert">
        <span className="state-mark" aria-hidden="true">!</span>
        <p className="section-kicker">TEMPORARY INTERRUPTION</p>
        <h1>Your planner could not load this view.</h1>
        <p>Your saved cloud data has not been changed. Try the view again, or return to the calm front door.</p>
        <div className="state-actions"><button className="primary-button" type="button" onClick={reset}>Try again</button><Link className="secondary-button" href="/">Return home</Link></div>
      </section>
    </main>
  );
}

