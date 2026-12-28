"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import { saveTaskDecision } from "@/app/app/actions";
import { useAppearance } from "@/components/appearance-provider";
import {
  buildPrioritizationSnapshot,
  selectEisenhowerBoardTasks,
  selectFullyResolvedTasks,
  selectNeedsClarityEditor,
  type EffortImpactBucket,
  type EisenhowerBucket,
  type PrioritizationSnapshot,
  type PrioritizedTask,
  type SaveTaskDecisionInput,
} from "@/domain/prioritization";

const EISENHOWER_GROUPS: Array<{ key: Exclude<EisenhowerBucket, "needs_clarity">; title: string; note: string }> = [
  { key: "do_first", title: "Do first", note: "Urgent and important" },
  { key: "schedule", title: "Schedule", note: "Important, with room to plan" },
  { key: "delegate_reduce", title: "Delegate or reduce", note: "Urgent, but less important" },
  { key: "release_backlog", title: "Release or backlog", note: "Neither urgent nor important" },
];

const EFFORT_GROUPS: Array<{ key: Exclude<EffortImpactBucket, "needs_clarity">; title: string }> = [
  { key: "quick_win", title: "Quick wins" },
  { key: "major_project", title: "Major projects" },
  { key: "consider", title: "Consider" },
  { key: "fill_in", title: "Fill-ins" },
  { key: "consider_releasing", title: "Consider releasing" },
];

export function PrioritizeView({ initial, cloudMode, onNotice, onStartFocus }: { initial: PrioritizationSnapshot; cloudMode: boolean; onNotice: (message: string) => void; onStartFocus: (taskId: string) => void }) {
  const { play } = useAppearance();
  const [tasks, setTasks] = useState(initial.tasks);
  const pendingRef = useRef(new Set<string>());
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const snapshot = useMemo(() => buildPrioritizationSnapshot(tasks), [tasks]);
  const clarityEditor = selectNeedsClarityEditor(snapshot);
  const eisenhowerBoardTasks = selectEisenhowerBoardTasks(snapshot);
  const fullyResolvedIds = new Set(selectFullyResolvedTasks(snapshot).map((task) => task.id));

  async function saveDecision(input: SaveTaskDecisionInput) {
    if (pendingRef.current.has(input.taskId)) return;
    const previousTask = tasks.find((task) => task.id === input.taskId);
    if (!previousTask) return;
    pendingRef.current.add(input.taskId);
    setPendingIds(new Set(pendingRef.current));
    const { taskId, ...decision } = input;
    setTasks((items) => items.map((item) => item.id === taskId ? { ...item, ...decision } : item));
    try {
      if (!cloudMode) {
        play("primary");
        onNotice("Decision cues updated in this preview. Cloud data was not changed.");
        return;
      }
      const result = await saveTaskDecision(input);
      onNotice(result.message);
      if (result.ok) play("primary");
      else setTasks((items) => items.map((item) => item.id === taskId ? previousTask : item));
    } catch {
      setTasks((items) => items.map((item) => item.id === taskId ? previousTask : item));
      onNotice("The connection paused before this decision was saved. Your other choices are still safe.");
    } finally {
      pendingRef.current.delete(taskId);
      setPendingIds(new Set(pendingRef.current));
    }
  }

  if (!snapshot.tasks.length) return <section className="panel prioritize-empty"><p className="section-kicker">SMART PRIORITIZE</p><h2>Nothing needs sorting.</h2><p>Add a task from Today or Inbox, then return here when you want help choosing.</p></section>;

  return <div className="prioritize-view">
    <section className="prioritize-intro" aria-labelledby="prioritize-heading">
      <div><p className="section-kicker">SMART PRIORITIZE</p><h2 id="prioritize-heading">Choose with less mental friction.</h2><p>Use only the cues that help. Recommendations explain themselves and stay under your control.</p></div>
      <span className="clarity-count">{snapshot.needsClarity.length} need{snapshot.needsClarity.length === 1 ? "s" : ""} clarity</span>
    </section>

    <section className="panel recommend-panel" aria-labelledby="recommended-heading">
      <div className="prioritize-section-heading"><div><p className="section-kicker">A CALM STARTING POINT</p><h3 id="recommended-heading">Recommended next</h3></div><span>Up to three</span></div>
      {snapshot.recommended.length ? <div className="recommend-grid">{snapshot.recommended.map((task, index) => <article className="recommend-card" key={task.id}><span className="recommend-rank">{index + 1}</span><div><h4>{task.title}</h4><p>{task.reason}</p><small>{task.nextAction || "Add a visible next action when you are ready."}</small><button className="text-button" type="button" onClick={() => { play("focusStart"); onStartFocus(task.id); }}>Start focus on this task</button></div></article>)}</div> : <p className="empty-state">Add a few decision cues below and recommendations will appear here.</p>}
    </section>

    {snapshot.needsClarity.length > 0 && <section className="panel clarity-panel" aria-labelledby="clarity-heading">
      <div className="prioritize-section-heading"><div><p className="section-kicker">ONE TASK AT A TIME</p><h3 id="clarity-heading">Needs clarity</h3></div><span>No pressure to decide everything</span></div>
      <div className="decision-list">{clarityEditor && <DecisionCard key={clarityEditor.id} task={clarityEditor} saving={pendingIds.has(clarityEditor.id)} onSave={saveDecision} />}</div>
    </section>}

    <section className="prioritize-board-section" aria-labelledby="eisenhower-heading">
      <div className="prioritize-section-heading"><div><p className="section-kicker">URGENCY × IMPORTANCE</p><h3 id="eisenhower-heading">Decision board</h3></div><span>Transparent categories</span></div>
      <div className="decision-board">{EISENHOWER_GROUPS.map((group) => <section className={`decision-column ${group.key}`} aria-labelledby={`bucket-${group.key}`} key={group.key}><header><h4 id={`bucket-${group.key}`}>{group.title}</h4><p>{group.note}</p></header><div>{eisenhowerBoardTasks.filter((task) => task.eisenhowerBucket === group.key).map((task) => fullyResolvedIds.has(task.id) ? <DecisionCard key={task.id} task={task} saving={pendingIds.has(task.id)} onSave={saveDecision} compact /> : <ReadOnlyDecisionCard key={task.id} task={task} />)}{!eisenhowerBoardTasks.some((task) => task.eisenhowerBucket === group.key) && <p className="bucket-empty">No tasks here.</p>}</div></section>)}</div>
    </section>

    <section className="panel effort-panel" aria-labelledby="effort-heading">
      <div className="prioritize-section-heading"><div><p className="section-kicker">IMPACT × EFFORT</p><h3 id="effort-heading">Shape the work</h3></div><span>Middle ground stays visible</span></div>
      <div className="effort-groups">{EFFORT_GROUPS.map((group) => <section key={group.key} aria-labelledby={`effort-${group.key}`}><h4 id={`effort-${group.key}`}>{group.title}</h4><ul>{snapshot.tasks.filter((task) => task.effortImpactBucket === group.key).map((task) => <li key={task.id}>{task.title}</li>)}{!snapshot.tasks.some((task) => task.effortImpactBucket === group.key) && <li className="bucket-empty">No tasks here.</li>}</ul></section>)}</div>
    </section>
  </div>;
}

function DecisionCard({ task, saving, onSave, compact = false }: { task: PrioritizedTask; saving: boolean; onSave: (input: SaveTaskDecisionInput) => Promise<void>; compact?: boolean }) {
  const [urgent, setUrgent] = useState(booleanValue(task.urgent));
  const [important, setImportant] = useState(booleanValue(task.important));
  const [impact, setImpact] = useState(task.impact?.toString() ?? "");
  const [effort, setEffort] = useState(task.effort?.toString() ?? "");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onSave({ taskId: task.id, urgent: parseBoolean(urgent), important: parseBoolean(important), impact: parseRating(impact), effort: parseRating(effort) });
  }

  return <article className={`decision-card ${compact ? "compact" : ""}`}>
    <div className="decision-card-copy"><h4>{task.title}</h4><p>{task.nextAction || "Choose the smallest visible next action."}</p><small>{task.estimateMinutes} min · {task.energy} energy</small></div>
    <details><summary aria-label={`Review decision cues for ${task.title}`}>Review decision cues</summary><form onSubmit={submit}>
      <div className="decision-fields">
        <label>Urgent?<select value={urgent} onChange={(event) => setUrgent(event.target.value)}><option value="unknown">Not decided</option><option value="yes">Yes</option><option value="no">No</option></select></label>
        <label>Important?<select value={important} onChange={(event) => setImportant(event.target.value)}><option value="unknown">Not decided</option><option value="yes">Yes</option><option value="no">No</option></select></label>
        <label>Impact <span>1–10</span><input type="number" inputMode="numeric" min="1" max="10" value={impact} onChange={(event) => setImpact(event.target.value)} placeholder="Optional" /></label>
        <label>Effort <span>1–10</span><input type="number" inputMode="numeric" min="1" max="10" value={effort} onChange={(event) => setEffort(event.target.value)} placeholder="Optional" /></label>
      </div>
      <button className="primary-button compact" type="submit" disabled={saving}>{saving ? "Saving…" : "Save cues"}</button>
    </form></details>
  </article>;
}

function ReadOnlyDecisionCard({ task }: { task: PrioritizedTask }) {
  return <article className="decision-card compact read-only" aria-label={`${task.title}, classified here; finish its current clarity step before editing again`}>
    <div className="decision-card-copy"><h4>{task.title}</h4><p>{task.nextAction || "Choose the smallest visible next action."}</p><small>{task.estimateMinutes} min · {task.energy} energy · Finish the clarity card above to edit</small></div>
  </article>;
}

function booleanValue(value: boolean | null) { return value === null ? "unknown" : value ? "yes" : "no"; }
function parseBoolean(value: string) { return value === "unknown" ? null : value === "yes"; }
function parseRating(value: string) { return value === "" ? null : Number(value); }
