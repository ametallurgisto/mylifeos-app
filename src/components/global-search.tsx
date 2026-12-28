"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { searchPlanner } from "@/app/app/actions";
import { useAppearance } from "@/components/appearance-provider";
import { LifeOsIcon, type LifeOsIconName } from "@/components/icons";
import type { PlannerSnapshot } from "@/domain/planner";
import type { PlannerSearchResult, SearchDestination } from "@/domain/search";

export type QuickCommandId =
  | "capture"
  | "focus"
  | "shutdown"
  | "fresh-start"
  | "triage"
  | "today"
  | "plan"
  | "reflect"
  | "life";

type QuickCommand = {
  id: QuickCommandId;
  label: string;
  detail: string;
  icon: LifeOsIconName;
  shortcut?: string;
};

const QUICK_COMMANDS: readonly QuickCommand[] = [
  { id: "capture", label: "Smart quick capture", detail: "Parse tasks, shopping, money, or notes", icon: "plus", shortcut: "N" },
  { id: "focus", label: "Start focus session", detail: "Open a protected block of attention", icon: "focus" },
  { id: "shutdown", label: "Shut down day", detail: "60-second wrap-up into Daily Journal", icon: "moon" },
  { id: "fresh-start", label: "Start fresh from now", detail: "Right-size remaining priorities", icon: "refresh" },
  { id: "triage", label: "Review attention", detail: "Clear items inline in one click", icon: "attention" },
  { id: "today", label: "Go to Today", detail: "Priorities, energy dial, and signals", icon: "today" },
  { id: "plan", label: "Go to Plan", detail: "Inbox, GTD, Prioritize, Time blocks, Week", icon: "inbox" },
  { id: "reflect", label: "Go to Reflect", detail: "Daily Journal and Weekly Review", icon: "journal" },
  { id: "life", label: "Go to Life hubs", detail: "Outcomes, Routines, Learning, Money, Health, Lifestyle", icon: "hubs" },
];

type GlobalSearchProps = {
  snapshot: PlannerSnapshot;
  cloudMode: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onNavigate: (view: SearchDestination) => void;
  onRunCommand?: (commandId: QuickCommandId) => void;
  onQuickCapture?: (text: string) => void;
};

export function GlobalSearch({
  snapshot,
  cloudMode,
  open,
  onOpen,
  onClose,
  onNavigate,
  onRunCommand,
  onQuickCapture,
}: GlobalSearchProps) {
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
    if (!open || !cloudMode || requestQuery.length < 2 || requestQuery.startsWith(">")) return;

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
  const isCommandMode = normalizedQuery.length === 0 || normalizedQuery.startsWith(">");
  const commandNeedle = normalizedQuery.startsWith(">") ? normalizedQuery.slice(1).trim().toLocaleLowerCase() : "";
  const filteredCommands = commandNeedle
    ? QUICK_COMMANDS.filter((command) => `${command.label} ${command.detail}`.toLocaleLowerCase().includes(commandNeedle))
    : QUICK_COMMANDS;
  const ready = !isCommandMode && normalizedQuery.length >= 2;
  const remoteResultIsCurrent = !cloudMode || remoteQuery === normalizedQuery;
  const showingLoading = cloudMode && ready && (!remoteResultIsCurrent || loading);

  function choose(result: PlannerSearchResult) {
    play("tap");
    onNavigate(result.view);
    closeSearch();
  }

  function runCommand(commandId: QuickCommandId) {
    play("tap");
    closeSearch();
    onRunCommand?.(commandId);
  }

  function captureQuery() {
    if (!onQuickCapture || !normalizedQuery) return;
    play("modalOpen");
    closeSearch();
    onQuickCapture(normalizedQuery);
  }

  return (
    <div className="modal-layer search-layer" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) { play("modalClose"); closeSearch(); } }}>
      <section className="search-modal" role="dialog" aria-modal="true" aria-labelledby="search-heading">
        <header className="search-head">
          <div><p className="section-kicker">COMMAND PALETTE</p><h2 id="search-heading">Find or do anything in LIFE OS.</h2></div>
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
            placeholder="Search hubs, type > for commands, or write a capture…"
            autoComplete="off"
          />
          <kbd>Esc</kbd>
        </label>
        <div className="search-body" aria-live="polite">
          {isCommandMode && onRunCommand ? (
            <section className="command-section" aria-label="Quick commands">
              <p className="command-heading">Quick commands</p>
              {filteredCommands.length > 0 ? (
                <div className="command-list" role="list">
                  {filteredCommands.map((command) => (
                    <button
                      type="button"
                      role="listitem"
                      className="command-item"
                      key={command.id}
                      onClick={() => runCommand(command.id)}
                    >
                      <span className="command-icon" aria-hidden="true">
                        <LifeOsIcon name={command.icon} size={16} />
                      </span>
                      <span className="command-copy">
                        <strong>{command.label}</strong>
                        <small>{command.detail}</small>
                      </span>
                      {command.shortcut ? <kbd>{command.shortcut}</kbd> : <span aria-hidden="true">→</span>}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="search-empty"><strong>No matching command.</strong><p>Clear &gt; to search your planner or capture a thought.</p></div>
              )}
            </section>
          ) : (
            <>
              {!ready && <div className="search-empty"><strong>Start with two letters.</strong><p>Search spans your hubs while keeping every result inside your private account.</p></div>}
              {showingLoading && <div className="search-empty"><strong>Searching your system…</strong><p>Bringing the scattered pieces into one place.</p></div>}
              {ready && !showingLoading && message && <div className="search-empty search-error"><strong>Search paused.</strong><p>{message}</p></div>}
              {ready && !showingLoading && !message && results.length === 0 && <div className="search-empty"><strong>No matches yet.</strong><p>Try a shorter phrase or capture it directly below.</p></div>}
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
              {ready && onQuickCapture && (
                <button type="button" className="search-capture-bar" onClick={captureQuery}>
                  <span>Smart capture &ldquo;{normalizedQuery}&rdquo;</span>
                  <span aria-hidden="true">→</span>
                </button>
              )}
            </>
          )}
        </div>
        <footer className="search-foot"><span><kbd>⌘</kbd><kbd>K</kbd> search &amp; commands</span><span><kbd>N</kbd> for smart capture</span></footer>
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
