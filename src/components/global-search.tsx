"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { searchPlanner } from "@/app/app/actions";
import { useAppearance } from "@/components/appearance-provider";
import { LifeOsIcon } from "@/components/icons";
import type { PlannerSnapshot } from "@/domain/planner";
import type { PlannerSearchResult, SearchDestination } from "@/domain/search";

type GlobalSearchProps = {
  snapshot: PlannerSnapshot;
  cloudMode: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onNavigate: (view: SearchDestination) => void;
};

export function GlobalSearch({ snapshot, cloudMode, open, onOpen, onClose, onNavigate }: GlobalSearchProps) {
  const { play } = useAppearance();
  const [query, setQuery] = useState("");
  const [remoteResults, setRemoteResults] = useState<PlannerSearchResult[]>([]);
  const [remoteQuery, setRemoteQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const localIndex = useMemo(() => buildLocalIndex(snapshot), [snapshot]);
  const localResults = useMemo(() => rankResults(localIndex, query), [localIndex, query]);
  const closeSearch = useCallback(() => {
    setQuery("");
    setRemoteResults([]);
    setRemoteQuery("");
    setMessage("");
    setLoading(false);
    onClose();
  }, [onClose]);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const isTyping = target?.matches("input, textarea, select, [contenteditable='true']");
      if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "k") {
        event.preventDefault();
        onOpen();
      } else if (!open && !isTyping && event.key === "/") {
        event.preventDefault();
        onOpen();
      } else if (open && event.key === "Escape") {
        event.preventDefault();
        closeSearch();
      }
    }

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [closeSearch, onOpen, open]);

  useEffect(() => {
    const requestQuery = query.trim();
    if (!open || !cloudMode || requestQuery.length < 2) return;

    let current = true;
    const timer = window.setTimeout(async () => {
      if (!current) return;
      setLoading(true);
      setMessage("");
      const response = await searchPlanner(requestQuery);
      if (!current) return;
      setRemoteResults(response.results);
      setRemoteQuery(requestQuery);
      setMessage(response.ok ? "" : response.message || "Search is temporarily unavailable.");
      setLoading(false);
    }, 250);

    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [cloudMode, open, query]);

  if (!open) return null;

  const results = cloudMode ? remoteResults : localResults;
  const normalizedQuery = query.trim();
  const ready = normalizedQuery.length >= 2;
  const remoteResultIsCurrent = !cloudMode || remoteQuery === normalizedQuery;
  const showingLoading = cloudMode && ready && (!remoteResultIsCurrent || loading);

  function choose(result: PlannerSearchResult) {
    play("tap");
    onNavigate(result.view);
    closeSearch();
  }

  return (
    <div className="modal-layer search-layer" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) { play("modalClose"); closeSearch(); } }}>
      <section className="search-modal" role="dialog" aria-modal="true" aria-labelledby="search-heading">
        <header className="search-head">
          <div><p className="section-kicker">GLOBAL SEARCH</p><h2 id="search-heading">Find anything in LIFE OS.</h2></div>
          <button className="modal-close" type="button" onClick={() => { play("modalClose"); closeSearch(); }} aria-label="Close search"><LifeOsIcon name="close" size={18} /></button>
        </header>
        <label className="search-field" htmlFor="global-search-input">
          <span aria-hidden="true"><LifeOsIcon name="search" size={18} /></span>
          <input
            id="global-search-input"
            autoFocus
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search tasks, goals, routines, learning, money…"
            autoComplete="off"
          />
          <kbd>Esc</kbd>
        </label>
        <div className="search-body" aria-live="polite">
          {!ready && <div className="search-empty"><strong>Start with two letters.</strong><p>Search spans your eight hubs while keeping every result inside your private account.</p></div>}
          {showingLoading && <div className="search-empty"><strong>Searching your system…</strong><p>Bringing the scattered pieces into one place.</p></div>}
          {ready && !showingLoading && message && <div className="search-empty search-error"><strong>Search paused.</strong><p>{message}</p></div>}
          {ready && !showingLoading && !message && results.length === 0 && <div className="search-empty"><strong>No matches yet.</strong><p>Try a shorter phrase or a different word.</p></div>}
          {ready && !showingLoading && !message && results.length > 0 && (
            <div className="search-results" role="list" aria-label={`${results.length} search results`}>
              {results.map((result) => (
                <button type="button" role="listitem" className="search-result" key={result.id} onClick={() => choose(result)}>
                  <span className="search-result-section">{result.section}</span>
                  <span className="search-result-copy"><strong>{result.title}</strong><small>{result.detail || `Open ${result.section}`}</small></span>
                  <span aria-hidden="true">→</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <footer className="search-foot"><span><kbd>⌘</kbd><kbd>K</kbd> to open</span><span>Select a result to open its hub</span></footer>
      </section>
    </div>
  );
}

function buildLocalIndex(snapshot: PlannerSnapshot): PlannerSearchResult[] {
  const results: PlannerSearchResult[] = [];
  const add = (id: string, title: string, detail: string, section: string, view: SearchDestination) => results.push({ id, title, detail, section, view });

  snapshot.priorities.forEach((item) => add(`priority:${item.id}`, item.title, item.nextAction, "Today", "today"));
  snapshot.inboxItems.forEach((item) => add(`inbox:${item.id}`, item.body, item.kind, "Inbox", "inbox"));
  [...snapshot.week.days.flatMap((day) => day.tasks), ...snapshot.week.backlog].forEach((item) => add(`task:${item.id}`, item.title, item.nextAction, "Plan", "week"));
  snapshot.timeBlocking.blocks.filter((item) => item.status !== "released").forEach((item) => add(`time-block:${item.id}`, item.title, `${item.blockType} · ${item.status}`, "Time blocks", "time-blocks"));
  snapshot.outcomes.goals.forEach((goal) => {
    add(`goal:${goal.id}`, goal.title, "Goal", "Outcomes", "outcomes");
    goal.projects.forEach((project) => {
      add(`project:${project.id}`, project.title, project.desiredOutcome, "Outcomes", "outcomes");
      project.milestones.forEach((milestone) => add(`milestone:${milestone.id}`, milestone.title, "Milestone", "Outcomes", "outcomes"));
    });
  });
  snapshot.routines.routines.forEach((item) => add(`routine:${item.id}`, item.title, item.minimumVersion, "Routines", "routines"));
  snapshot.learning.items.forEach((item) => add(`learning:${item.id}`, item.title, [item.creator, item.itemType].filter(Boolean).join(" · "), "Learning", "learning"));
  snapshot.reflection.recentEntries.forEach((item) => add(`reflection:${item.id}`, item.win || item.body || "Reflection", item.date, "Reflection", "reflection"));
  snapshot.money.budgets.forEach((item) => add(`budget:${item.id}`, item.name, `Budget · ${item.category}`, "Money", "money"));
  snapshot.money.transactions.forEach((item) => add(`transaction:${item.id}`, item.merchant || item.category || "Transaction", item.note, "Money", "money"));
  snapshot.money.subscriptions.forEach((item) => add(`subscription:${item.id}`, item.name, `${item.cadence} subscription`, "Money", "money"));
  snapshot.health.metrics.forEach((item) => add(`metric:${item.id}`, item.name, `Health metric · ${item.unit}`, "Health", "health"));
  snapshot.health.workouts.forEach((item) => add(`workout:${item.id}`, item.activity, item.note, "Health", "health"));
  snapshot.lifestyle.shoppingItems.forEach((item) => add(`shopping:${item.id}`, item.name, [item.quantity, item.category].filter(Boolean).join(" · "), "Lifestyle", "lifestyle"));
  snapshot.lifestyle.recipes.forEach((item) => add(`recipe:${item.id}`, item.title, "Recipe", "Lifestyle", "lifestyle"));
  snapshot.lifestyle.watchItems.forEach((item) => add(`watch:${item.id}`, item.title, `${item.mediaType} · ${item.status}`, "Lifestyle", "lifestyle"));

  return dedupe(results);
}

function rankResults(results: PlannerSearchResult[], query: string) {
  const normalized = query.trim().toLocaleLowerCase();
  if (normalized.length < 2) return [];
  return results
    .filter((result) => `${result.title} ${result.detail} ${result.section}`.toLocaleLowerCase().includes(normalized))
    .sort((left, right) => {
      const rank = (title: string) => title.toLocaleLowerCase() === normalized ? 0 : title.toLocaleLowerCase().startsWith(normalized) ? 1 : 2;
      return rank(left.title) - rank(right.title) || left.title.localeCompare(right.title);
    })
    .slice(0, 30);
}

function dedupe(results: PlannerSearchResult[]) {
  return Array.from(new Map(results.map((result) => [result.id, result])).values());
}
