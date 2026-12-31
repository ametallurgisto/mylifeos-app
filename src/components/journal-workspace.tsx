"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAppearance } from "@/components/appearance-provider";
import type { ReflectionEntry, ReflectionSnapshot, SaveReflectionInput } from "@/domain/planner";
import type { JournalMode, JournalSaveStatus } from "@/domain/journal";
import { buildJournalPatterns, filterJournalEntries, journalContentMatches, journalHasContent, JournalConflictError, mergeJournalDraft, SerializedJournalAutosave } from "@/domain/journal";
import { deleteDailyReflection, saveDailyReflection } from "@/app/app/actions";

const emptyEntry = (date: string): ReflectionEntry => ({ id: "", date, mode: "quick", body: "", moodRating: null, energyRating: null, win: "", challenge: "", lesson: "", tomorrow: "", gratitude: "", tags: [], version: 0, updatedAt: "" });

export function TodayJournalCard({ reflection, cloudMode, onOpen, onEntryChange }: { reflection: ReflectionSnapshot; cloudMode: boolean; onOpen: (entry: ReflectionEntry) => void; onEntryChange?: (entry: ReflectionEntry) => void }) {
  const { play } = useAppearance();
  const { entry, status, conflict, update, flush } = useJournalAutosave(reflection, cloudMode, onEntryChange);
  const openFull = async () => onOpen(await flush());

  return <aside className="today-journal-card" aria-labelledby="today-journal-heading">
    <div><p className="section-kicker">DAILY JOURNAL</p><h3 id="today-journal-heading">A sentence is enough.</h3><p>Capture what is present without turning it into another task.</p></div>
    <div className="today-journal-input"><label><span className="sr-only">Today&apos;s journal sentence</span><textarea rows={2} maxLength={10000} value={entry.body} onChange={(event) => update({ body: event.target.value, mode: entry.id ? entry.mode : "quick" })} placeholder="What is on your mind?" /></label><div className="today-journal-signals"><CompactRating label="Quick mood" value={entry.moodRating} onChange={(value) => { play(value === null ? "toggleOff" : "toggleOn"); update({ moodRating: value }); }} /><CompactRating label="Quick energy" value={entry.energyRating} onChange={(value) => { play(value === null ? "toggleOff" : "toggleOn"); update({ energyRating: value }); }} /></div></div>
    {conflict && <ConflictBanner {...conflict} />}
    <footer><SaveState status={status} /><button className="text-button" type="button" onClick={() => void openFull()}>Write more →</button></footer>
  </aside>;
}

export function JournalWorkspace({ reflection, cloudMode, onEntryChange }: { reflection: ReflectionSnapshot; cloudMode: boolean; onEntryChange?: (entry: ReflectionEntry) => void }) {
  const { play } = useAppearance();
  const [view, setView] = useState<"today" | "past" | "patterns">("today");
  const { entry, replacement, resetEntry, status, setStatus, conflict, update, flush } = useJournalAutosave(reflection, cloudMode, onEntryChange);
  const [query, setQuery] = useState("");
  const [moodFilter, setMoodFilter] = useState<number | null>(null);
  const [tagFilter, setTagFilter] = useState("");
  const [tagDraft, setTagDraft] = useState(entry.tags.join(", "));
  const [tagSource, setTagSource] = useState(replacement);
  if (tagSource !== replacement) {
    setTagSource(replacement);
    setTagDraft(replacement.entry.tags.join(", "));
  }
  const [page, setPage] = useState(1);
  const [range, setRange] = useState<30 | 90 | 0>(30);
  const removeToday = async () => {
    if (!entry.id || !window.confirm("Delete today’s journal entry? This cannot be undone.")) return;
    const current = await flush();
    if (!cloudMode) { const empty = emptyEntry(reflection.today); resetEntry(empty); onEntryChange?.(empty); return; }
    const result = await deleteDailyReflection({ date: current.date, expectedVersion: current.version });
    if (result.ok) { const empty = emptyEntry(reflection.today); resetEntry(empty); onEntryChange?.(empty); }
    else setStatus(result.conflict ? "conflict" : "error");
  };
  const filtered = useMemo(() => filterJournalEntries(reflection.recentEntries, { query, mood: moodFilter, tag: tagFilter }), [reflection.recentEntries, query, moodFilter, tagFilter]);
  const pageSize = 6;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visible = filtered.slice((page - 1) * pageSize, page * pageSize);
  const patternsEntries = useMemo(() => range === 0 ? reflection.recentEntries : reflection.recentEntries.filter((item) => daysBetween(item.date, reflection.today) < range), [range, reflection]);
  const patterns = buildJournalPatterns(patternsEntries);

  return <section className="journal-workspace" aria-labelledby="journal-heading">
    <header className="journal-hero"><div><p className="section-kicker">DAILY JOURNAL &amp; REFLECTION</p><h2 id="journal-heading">Notice the day. Keep only what helps.</h2><p>Quick when attention is limited, guided when prompts help, and open when you want room to write.</p></div><div className="reflection-permission"><span>○</span><div><strong>Nothing to catch up on.</strong><p>Missed days stay blank. Begin again today.</p></div></div></header>
    <nav className="journal-tabs" aria-label="Journal views">{[["today","Today"],["past","Past Entries"],["patterns","Patterns"]].map(([key,label]) => <button type="button" aria-current={view === key ? "page" : undefined} className={view === key ? "active" : ""} onClick={() => { if (view !== key) play("tap"); setView(key as typeof view); }} key={key}>{label}</button>)}</nav>
    {reflection.historyLimitReached && <p className="journal-cap-notice" role="note">History is showing the newest 180 entries. Older entries remain safely stored and included in your account export.</p>}

    {view === "today" && <div className="journal-editor">
      <div className="journal-mode" role="group" aria-label="Writing mode">{(["quick","guided","free"] as JournalMode[]).map((mode) => <button type="button" className={entry.mode === mode ? "selected" : ""} aria-pressed={entry.mode === mode} onClick={() => { play("tap"); update({ mode }); }} key={mode}>{mode[0].toUpperCase()+mode.slice(1)}</button>)}</div>
      <div className="journal-editor-head"><div><h3>{formatDate(reflection.today)}</h3><p>{entry.mode === "quick" ? "One sentence and an optional signal." : entry.mode === "guided" ? "Use only the prompts that feel useful." : "A quiet page with no required structure."}</p></div><SaveState status={status} /></div>
      {conflict && <ConflictBanner {...conflict} />}
      {entry.mode !== "free" && <div className="journal-signals"><Rating label="Mood" value={entry.moodRating} onChange={(value) => { play(value === null ? "toggleOff" : "toggleOn"); update({ moodRating: value }); }} /><Rating label="Energy" value={entry.energyRating} onChange={(value) => { play(value === null ? "toggleOff" : "toggleOn"); update({ energyRating: value }); }} /></div>}
      <label className="journal-main-field">{entry.mode === "free" ? "Write freely" : "What is on your mind?"}<textarea rows={entry.mode === "free" ? 14 : 5} maxLength={10000} value={entry.body} onChange={(event) => update({ body: event.target.value })} placeholder="Start wherever you are…" /></label>
      {entry.mode === "guided" && <div className="journal-prompt-grid">
        <Prompt label="What went well?" value={entry.win} onChange={(value) => update({ win: value })} />
        <Prompt label="What felt difficult?" value={entry.challenge} onChange={(value) => update({ challenge: value })} />
        <Prompt label="What did you learn?" value={entry.lesson} onChange={(value) => update({ lesson: value })} />
        <Prompt label="What would make tomorrow easier?" value={entry.tomorrow} onChange={(value) => update({ tomorrow: value })} />
        <Prompt label="A meaningful or grateful moment" value={entry.gratitude} onChange={(value) => update({ gratitude: value })} />
      </div>}
      <label className="journal-tags">Tags <span>optional, separated by commas</span><input maxLength={500} value={tagDraft} onChange={(event) => { setTagDraft(event.target.value); update({ tags: parseTags(event.target.value) }); }} placeholder="focus, energy, family" /></label>
      <div className="journal-privacy"><span>Private to your account. Journal text is never included in reminders, URLs, or browser storage.</span>{entry.id && <button className="text-button danger" type="button" onClick={() => void removeToday()}>Delete today&apos;s entry</button>}</div>
    </div>}

    {view === "past" && <div className="journal-past"><p className="journal-readonly-note">Past entries are read-only in this release. Historical editing is planned for a later step.</p><div className="journal-filters"><label>Search entries<input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search your own words" /></label><label>Mood<select value={moodFilter ?? ""} onChange={(event) => { setMoodFilter(event.target.value ? Number(event.target.value) : null); setPage(1); }}><option value="">Any mood</option>{[1,2,3,4,5].map((value)=><option value={value} key={value}>{value}</option>)}</select></label><label>Tag<input value={tagFilter} onChange={(event) => { setTagFilter(event.target.value); setPage(1); }} placeholder="focus" /></label></div>
      {visible.length ? <div className="journal-entry-grid">{visible.map((item) => <JournalCard entry={item} key={item.id} />)}</div> : <div className="journal-empty"><span>✎</span><h3>No entries match this view.</h3><p>Adjust the filters, or leave this space quiet.</p></div>}
      {pageCount > 1 && <div className="journal-pagination"><button type="button" disabled={page === 1} onClick={() => setPage((value) => value-1)}>Previous</button><span>Page {page} of {pageCount}</span><button type="button" disabled={page === pageCount} onClick={() => setPage((value) => value+1)}>Next</button></div>}
    </div>}

    {view === "patterns" && <div className="journal-patterns"><div className="journal-range" role="group" aria-label="Pattern range">{[[30,"30 days"],[90,"90 days"],[0,"All loaded"]].map(([value,label]) => <button type="button" className={range === value ? "selected" : ""} onClick={() => { play("tap"); setRange(value as typeof range); }} key={value}>{label}</button>)}</div><div className="reflection-summary"><article><span>◷</span><div><strong>{patterns.reflectedDays}</strong><small>days noticed</small></div></article><article><span>☺</span><div><strong>{patterns.averageMood ?? "—"}</strong><small>average mood</small></div></article><article><span>↯</span><div><strong>{patterns.averageEnergy ?? "—"}</strong><small>average energy</small></div></article><article><span>✦</span><div><strong>{patterns.winsCaptured}</strong><small>wins captured</small></div></article></div><section className="journal-tag-patterns"><h3>Tags you used most</h3>{patterns.commonTags.length ? <div>{patterns.commonTags.map(({tag,count}) => <span key={tag}>{tag} <b>{count}</b></span>)}</div> : <p>Add optional tags to see simple counts here.</p>}</section><p className="journal-pattern-note">These are factual counts and averages from your entries—not diagnoses, predictions, or AI interpretations.</p></div>}
  </section>;
}

type Replacement = { entry: ReflectionEntry; dropsDraft: boolean };
type JournalConflict = { ready: boolean; tooLong: boolean; onMerge: () => void; onDiscard: () => void; onRefresh: () => void };

// Entries in history come straight from the server, while `todayEntry` can be a local draft from another view.
const savedToday = (reflection: ReflectionSnapshot) => reflection.recentEntries.find((item) => item.date === reflection.today) ?? emptyEntry(reflection.today);

function startingPoint(reflection: ReflectionSnapshot, cloudMode: boolean) {
  const entry = reflection.todayEntry ?? emptyEntry(reflection.today);
  const server = cloudMode ? savedToday(reflection) : null;
  if (!server || server.date !== entry.date || server.version < entry.version || journalContentMatches(entry, server)) return { entry, server, base: entry, draft: false, behind: false };
  // A draft handed over by another view may not have reached the server yet.
  const behind = server.version > entry.version;
  if (behind && !journalHasContent(entry)) return { entry, server, base: entry, draft: false, behind: false };
  return { entry, server, base: behind ? { ...emptyEntry(entry.date), id: entry.id, version: entry.version, updatedAt: entry.updatedAt } : server, draft: true, behind };
}

function useJournalAutosave(reflection: ReflectionSnapshot, cloudMode: boolean, onEntryChange?: (entry: ReflectionEntry) => void) {
  const router = useRouter();
  const [start] = useState(() => startingPoint(reflection, cloudMode));
  const [entry, setEntry] = useState(start.entry);
  // What the server is known to hold for this editor. Unsaved writing builds on top of it.
  const [base, setBase] = useState(start.base);
  const [server, setServer] = useState(start.server);
  const [seenEntries, setSeenEntries] = useState(reflection.recentEntries);
  // Set whenever the editor content is replaced by something other than typing.
  const [replacement, setReplacement] = useState<Replacement>({ entry: start.entry, dropsDraft: false });
  const [blocked, setBlocked] = useState(start.behind);
  const [saveStatus, setSaveStatus] = useState<JournalSaveStatus>(start.draft ? "dirty" : start.entry.id ? "saved" : "idle");
  const latestRef = useRef(start.entry);
  const unsavedRef = useRef(start.draft);
  const timerRef = useRef<number | null>(null);

  const setStatus = (next: JournalSaveStatus) => {
    setSaveStatus(next);
    if (next !== "conflict") return;
    setBlocked(true);
    if (cloudMode) router.refresh();
  };
  const [queue] = useState(() => new SerializedJournalAutosave<ReflectionEntry>(
      start.entry.version,
      async (value, expectedVersion) => {
        if (!journalHasContent(value) && expectedVersion === 0) return { id: "", version: 0, updatedAt: "" };
        if (!cloudMode) return { id: value.id || `demo-journal-${value.date}`, version: expectedVersion + 1, updatedAt: new Date().toISOString() };
        const result = await saveDailyReflection(toSaveInput({ ...value, expectedVersion } as ReflectionEntry & { expectedVersion: number }));
        if (!result.ok || !result.saved) {
          if (result.conflict) throw new JournalConflictError();
          throw new Error("Journal save failed");
        }
        return result.saved;
      },
      setStatus,
      (value, saved, isLatest) => {
        const next = { ...value, id: saved.id, version: saved.version, updatedAt: saved.updatedAt };
        setBase(next);
        // Writing added during the request stays, now based on the version just saved.
        setEntry((current) => ({ ...current, id: saved.id, version: saved.version, updatedAt: saved.updatedAt }));
        if (isLatest) onEntryChange?.(next);
      },
    ));

  if (cloudMode && seenEntries !== reflection.recentEntries) {
    setSeenEntries(reflection.recentEntries);
    setServer(savedToday(reflection));
  }

  const unsaved = saveStatus !== "saved" && saveStatus !== "idle";
  // While saving, a newer server version may be this very save, so wait for the result.
  const settled = saveStatus !== "saving";
  const sameDay = server?.date === base.date;
  const newer = server !== null && settled && (sameDay ? server.version > base.version : server.date > base.date);
  if (newer && (!unsaved || (sameDay && journalContentMatches(entry, server)))) {
    setEntry(server);
    setBase(server);
    setReplacement({ entry: server, dropsDraft: unsaved });
    setBlocked(false);
    setSaveStatus(server.id ? "saved" : "idle");
  }
  // After a refused save the entry may also have been deleted or recreated, which lowers its version.
  const latest = unsaved && settled && sameDay && server && (newer || (blocked && server.version !== base.version)) ? server : null;
  const merged = latest ? mergeJournalDraft(latest, entry, base) : null;

  const clearTimer = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
  };

  // Before the next keystroke, point the queue at the adopted version.
  useLayoutEffect(() => {
    latestRef.current = replacement.entry;
    if (replacement.dropsDraft) queue.reset(replacement.entry.version);
    else queue.syncServerVersion(replacement.entry.version);
  }, [queue, replacement]);

  useLayoutEffect(() => { latestRef.current = { ...latestRef.current, id: base.id, version: base.version, updatedAt: base.updatedAt }; }, [base]);
  useLayoutEffect(() => { unsavedRef.current = unsaved; }, [unsaved]);

  // Saving over a newer version would be refused, so pause until the person chooses.
  useEffect(() => {
    if (!latest || timerRef.current === null) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = null;
  }, [latest]);

  // The previous view usually finishes saving its own draft. Save it here only if that did not happen.
  useEffect(() => {
    if (!start.draft || start.behind) return;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (!unsavedRef.current) return;
      queue.edit(latestRef.current);
      void queue.flush();
    }, 2500);
  }, [queue, start]);

  // Hand unsaved writing back to the planner when this view closes.
  useEffect(() => () => { if (unsavedRef.current) onEntryChange?.(latestRef.current); }, [onEntryChange]);

  const update = (patch: Partial<ReflectionEntry>) => {
    const next = { ...latestRef.current, ...patch };
    latestRef.current = next;
    setEntry(next);
    onEntryChange?.(next);
    queue.edit(next);
    clearTimer();
    if (blocked || latest) return;
    timerRef.current = window.setTimeout(() => { timerRef.current = null; void queue.flush(); }, 900);
  };

  const flush = async () => {
    clearTimer();
    await queue.flush();
    return queue.lastSaved ? { ...latestRef.current, id: queue.lastSaved.id, version: queue.lastSaved.version, updatedAt: queue.lastSaved.updatedAt } : latestRef.current;
  };

  const resetEntry = (next: ReflectionEntry) => {
    clearTimer();
    queue.reset(next.version);
    latestRef.current = next;
    setEntry(next);
    setBase(next);
    // Anything already loaded predates this reset. The next refresh brings the current version.
    setServer(null);
    setBlocked(false);
    setReplacement({ entry: next, dropsDraft: false });
  };

  const addDraftBelowLatest = () => {
    if (!latest || !merged) return;
    resetEntry(latest);
    onEntryChange?.(merged);
    if (journalContentMatches(merged, latest)) return;
    latestRef.current = merged;
    setEntry(merged);
    setReplacement({ entry: merged, dropsDraft: false });
    queue.edit(merged);
    void queue.flush();
  };

  const discardDraft = () => {
    if (!latest) return;
    resetEntry(latest);
    onEntryChange?.(latest);
  };

  const status: JournalSaveStatus = blocked || latest ? "conflict" : saveStatus;
  const conflict: JournalConflict | null = status === "conflict"
    ? { ready: latest !== null, tooLong: latest !== null && merged === null, onMerge: addDraftBelowLatest, onDiscard: discardDraft, onRefresh: () => router.refresh() }
    : null;
  return { entry, replacement, resetEntry, status, setStatus, conflict, update, flush };
}

function ConflictBanner({ ready, tooLong, onMerge, onDiscard, onRefresh }: JournalConflict) {
  return <div className="journal-conflict-banner" role="status">
    <div><strong>This entry has a newer version.</strong><p>{!ready ? "Your draft is safe here. Load the newer version to choose what to keep." : tooLong ? "Your draft is safe here, but the two are too long for one entry. Shorten your draft, or copy it somewhere first." : "It changed in another tab or through a connected assistant. Your draft is safe here, and saving is paused until you choose."}</p></div>
    <div className="journal-conflict-actions">{ready
      ? <><button className="secondary-button" type="button" disabled={tooLong} onClick={onMerge}>Add my draft below latest version</button><button className="text-button danger" type="button" onClick={onDiscard}>Discard my draft &amp; load latest</button></>
      : <button className="secondary-button" type="button" onClick={onRefresh}>Load the newer version</button>}</div>
  </div>;
}

function SaveState({ status }: { status: JournalSaveStatus }) { return <span className={`journal-save-state ${status}`} role="status">{{ idle: "Not saved yet", dirty: "Waiting to save…", saving: "Saving…", saved: "Saved", error: "Not saved — check your connection", conflict: "Paused — your draft is not saved yet" }[status]}</span>; }
function Rating({ label, value, onChange }: { label: string; value: number | null; onChange: (value: number | null) => void }) { return <fieldset><legend>{label}</legend><div>{[1,2,3,4,5].map((number) => <button type="button" aria-pressed={value === number} className={value === number ? "selected" : ""} onClick={() => onChange(value === number ? null : number)} key={number}>{number}</button>)}</div></fieldset>; }
function CompactRating({ label, value, onChange }: { label: string; value: number | null; onChange: (value: number | null) => void }) { return <fieldset><legend>{label}</legend><div>{[1,2,3,4,5].map((number) => <button type="button" aria-label={`${label} ${number}`} aria-pressed={value === number} className={value === number ? "selected" : ""} onClick={() => onChange(value === number ? null : number)} key={number}>{number}</button>)}</div></fieldset>; }
function Prompt({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) { return <label>{label}<textarea rows={3} maxLength={1500} value={value} onChange={(event) => onChange(event.target.value)} /></label>; }
const LONG_ENTRY_CHARACTERS = 1200;
function JournalCard({ entry }: { entry: ReflectionEntry }) {
  const [expanded, setExpanded] = useState(false);
  const long = entry.body.length > LONG_ENTRY_CHARACTERS;
  const prompts = [["What went well", entry.win], ["What felt difficult", entry.challenge], ["What you learned", entry.lesson], ["For tomorrow", entry.tomorrow], ["Grateful for", entry.gratitude]].filter(([, text]) => text.trim());
  return <article className="journal-entry-card">
    <header><strong>{formatDate(entry.date)}</strong><span>{entry.mode}</span></header>
    {entry.body && <p className={long && !expanded ? "clamped" : undefined}>{entry.body}</p>}
    {long && <button className="text-button" type="button" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>{expanded ? "Show less" : "Show full entry"}</button>}
    {prompts.length > 0 && <dl>{prompts.map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>}
    <div>{entry.moodRating && <span>☺ {entry.moodRating}</span>}{entry.energyRating && <span>↯ {entry.energyRating}</span>}{entry.tags.map((tag) => <span key={tag}>#{tag}</span>)}</div>
  </article>;
}
function formatDate(date: string) { return new Intl.DateTimeFormat("en", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`)); }
function parseTags(value: string) { return [...new Set(value.split(",").map((item) => item.trim().toLocaleLowerCase()).filter(Boolean))].slice(0,12); }
function daysBetween(date: string, today: string) { return Math.floor((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${date}T12:00:00Z`)) / 86400000); }
function toSaveInput(entry: ReflectionEntry & { expectedVersion?: number }): SaveReflectionInput { return { date: entry.date, mode: entry.mode, body: entry.body, moodRating: entry.moodRating, energyRating: entry.energyRating, win: entry.win, challenge: entry.challenge, lesson: entry.lesson, tomorrow: entry.tomorrow, gratitude: entry.gratitude, tags: entry.tags, expectedVersion: entry.expectedVersion ?? entry.version }; }
