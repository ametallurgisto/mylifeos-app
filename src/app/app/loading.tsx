export default function PlannerLoading() {
  return (
    <main className="loading-page" aria-busy="true" aria-live="polite">
      <p className="section-kicker">LOADING YOUR PLANNER</p>
      <h1>Bringing today into focus…</h1>
      <div className="loading-grid" aria-hidden="true"><span /><span /><span /><span /></div>
    </main>
  );
}

