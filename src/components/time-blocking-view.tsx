"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createTimeBlock, releaseTimeBlock, setTimeBlockStatus, updateTimeBlock } from "@/app/app/actions";
import { useAppearance } from "@/components/appearance-provider";
import { buildLocalDateTime, TIME_BLOCK_DURATIONS, timeBlockDurationMinutes, type SaveTimeBlockInput, type TimeBlock, type TimeBlockingSnapshot, type TimeBlockType } from "@/domain/time-blocking";
import type { PrioritizedTask } from "@/domain/prioritization";

type Result = { ok: boolean; message: string; conflict?: boolean; stale?: boolean; block?: TimeBlock };

export function TimeBlockingView({ initial, tasks, cloudMode, onNotice, onStartFocus }: {
  initial: TimeBlockingSnapshot; tasks: PrioritizedTask[]; cloudMode: boolean; onNotice: (message: string) => void; onStartFocus: (taskId: string) => void;
}) {
  const router = useRouter();
  const { play } = useAppearance();
  const [blocks, setBlocks] = useState(initial.blocks);
  const [prevBlocks, setPrevBlocks] = useState(initial.blocks);
  // A refresh can bring blocks changed in another tab or by a connected assistant. An open form keeps its own state.
  if (cloudMode && prevBlocks !== initial.blocks) {
    setPrevBlocks(initial.blocks);
    setBlocks(initial.blocks);
  }
  const [day, setDay] = useState(initial.today);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TimeBlock | null>(null);
  const [taskId, setTaskId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [time, setTime] = useState("09:00");
  const [duration, setDuration] = useState(25);
  const [customDuration, setCustomDuration] = useState(35);
  const [type, setType] = useState<TimeBlockType>("focus");
  const [busy, setBusy] = useState(false);
  const [conflictInput, setConflictInput] = useState<SaveTimeBlockInput | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const modalRef = useRef<HTMLFormElement>(null);
  const initialFocusRef = useRef<HTMLSelectElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const firstDay = initial.days[0]?.date ?? initial.today;
  const lastDay = initial.days.at(-1)?.date ?? initial.today;
  const closeDialog = useCallback(() => {
    play("modalClose");
    setOpen(false); setConflictInput(null);
    window.setTimeout(() => returnFocusRef.current?.focus(),0);
  },[play]);

  const visible = useMemo(() => blocks.filter((block) => block.status !== "released" && localDateKey(block.startsAt, initial.timezone) === day), [blocks, day, initial.timezone]);
  const plannedMinutes = visible.filter((block) => block.status === "planned" || block.status === "moved").reduce((sum, block) => sum + timeBlockDurationMinutes(block), 0);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => initialFocusRef.current?.focus());
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); closeDialog(); return; }
      if (event.key !== "Tab" || !modalRef.current) return;
      const controls = Array.from(modalRef.current.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'));
      if (!controls.length) return;
      const first = controls[0]; const last = controls[controls.length-1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown",handleKey);
    return () => { window.cancelAnimationFrame(frame); document.removeEventListener("keydown",handleKey); };
  },[closeDialog,open]);

  function begin(block?: TimeBlock) {
    play("modalOpen");
    returnFocusRef.current=document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEditing(block ?? null); setConflictInput(null); setOpen(true);
    if (block) {
      const parts = localParts(block.startsAt, initial.timezone); setDay(parts.date); setTime(parts.time); setDuration(timeBlockDurationMinutes(block)); setCustomDuration(timeBlockDurationMinutes(block));
      setTaskId(block.taskId ?? ""); setTitle(block.title); setDescription(block.description); setType(block.blockType);
    } else { setTaskId(""); setTitle(""); setDescription(""); setDuration(25); setType("focus"); }
  }

  function chooseTask(id: string) {
    setTaskId(id); const task = tasks.find((item) => item.id === id);
    if (task) { const estimate = Math.max(5, Math.min(720, task.estimateMinutes)); if (!title || tasks.some((item) => item.title === title)) setTitle(task.title); setDuration(TIME_BLOCK_DURATIONS.includes(estimate as never) ? estimate : 0); setCustomDuration(estimate); }
  }

  async function submit(event: FormEvent, allowOverlap = false) {
    event.preventDefault();
    const selectedDuration = duration === 0 ? customDuration : duration;
    const input = { ...(editing ? { id: editing.id, expectedVersion: editing.version } : {}), taskId: taskId || null, title, description, localStart: buildLocalDateTime(day, time), durationMinutes: selectedDuration, blockType: type, timezone: initial.timezone, allowOverlap };
    await save(input);
  }

  async function save(input: SaveTimeBlockInput) {
    if (busy) return; setBusy(true);
    let result: Result;
    if (!cloudMode) result = { ok: true, message: "Time protected in this preview. Cloud data was not changed.", block: previewBlock(input as never, editing) };
    else result = (editing ? await updateTimeBlock(input) : await createTimeBlock(input)) as Result;
    setBusy(false); onNotice(result.message); setAnnouncement(result.message);
    if (result.conflict) { setConflictInput(input); return; }
    if (!result.ok || !result.block) return;
    play("primary");
    setBlocks((current) => editing ? current.map((item) => item.id === result.block!.id ? result.block! : item) : [...current, result.block!].sort((a,b) => a.startsAt.localeCompare(b.startsAt)));
    closeDialog(); setEditing(null); if (cloudMode) router.refresh();
  }

  async function mutate(block: TimeBlock, action: "completed" | "skipped" | "planned" | "released") {
    if (busy) return; setBusy(true);
    const result = cloudMode
      ? action === "released" ? await releaseTimeBlock({ id: block.id, expectedVersion: block.version }) : await setTimeBlockStatus({ id: block.id, expectedVersion: block.version }, action)
      : { ok: true, message: action === "released" ? "Time released in this preview." : "Block updated in this preview.", block: { ...block, status: action, version: block.version + 1 } };
    setBusy(false); onNotice(result.message); setAnnouncement(result.message);
    if (result.ok && result.block) { play(action === "completed" ? "complete" : action === "planned" ? "toggleOn" : "toggleOff"); setBlocks((current) => current.map((item) => item.id === block.id ? result.block as TimeBlock : item)); if (cloudMode) router.refresh(); }
  }

  return <section className="time-blocking-view" aria-labelledby="time-blocking-heading">
    <p className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</p>
    <div className="time-blocking-hero"><div><p className="section-kicker">TIME BLOCKING</p><h2 id="time-blocking-heading">Give time a gentle shape.</h2><p>Protect attention without filling every minute. Open space is healthy capacity.</p></div><button className="primary-button compact" type="button" onClick={() => begin()}>＋ Protect time</button></div>
    <div className="time-block-days" role="group" aria-label="Choose a day">{initial.days.map((item) => <button type="button" className={day === item.date ? "selected" : ""} aria-pressed={day === item.date} onClick={() => { play("tap"); setDay(item.date); }} key={item.date}><span>{item.label}</span><strong>{item.dayNumber}</strong>{item.isToday && <small>Today</small>}</button>)}</div>
    <section className="panel time-block-capacity" aria-label="Day capacity"><div><strong>{plannedMinutes} min protected</strong><span>{Math.max(0, initial.capacityMinutes-plannedMinutes)} min left open</span></div><div className="mini-progress" aria-hidden="true"><span style={{ width: `${Math.min(100,(plannedMinutes/initial.capacityMinutes)*100)}%` }} /></div><p>{plannedMinutes > initial.capacityMinutes ? "This day is carrying more than your preferred capacity. Nothing is wrong—consider releasing one block." : "Enough structure to guide you, with room for transitions and interruptions."}</p></section>
    <section className="panel time-block-agenda" aria-labelledby="agenda-heading"><div className="focus-section-heading"><div><p className="section-kicker">DAY AGENDA</p><h3 id="agenda-heading">Protected time</h3></div><span>{visible.length} {visible.length === 1 ? "block" : "blocks"}</span></div>
      {visible.length ? <ol>{visible.map((block) => <li className={`time-block-card ${block.blockType} ${block.status}`} key={block.id}><time>{localParts(block.startsAt,initial.timezone).time}</time><div><span className="time-block-kind">{block.blockType} · {timeBlockDurationMinutes(block)} min</span><strong>{block.title}</strong>{block.description && <p>{block.description}</p>}<small>{block.status === "completed" ? "Completed block · linked task unchanged" : block.status === "skipped" ? "Skipped without judgment" : "Planned"}</small><div className="time-block-actions">{block.taskId && (block.status === "planned" || block.status === "moved") && <button type="button" onClick={() => { play("focusStart"); onStartFocus(block.taskId!); }}>Start focus</button>}<button type="button" onClick={() => begin(block)}>Move or edit</button>{block.status === "completed" || block.status === "skipped" ? <button type="button" disabled={busy} onClick={() => void mutate(block,"planned")}>Return to plan</button> : <><button type="button" disabled={busy} onClick={() => void mutate(block,"completed")}>Done</button><button type="button" disabled={busy} onClick={() => void mutate(block,"skipped")}>Skip</button></>}<button type="button" disabled={busy} onClick={() => void mutate(block,"released")}>Release time</button></div></div></li>)}</ol> : <div className="time-block-empty"><span aria-hidden="true">◌</span><h3>No blocks here yet.</h3><p>Leaving the day open is allowed. Protect only what would make the day easier to enter.</p><button className="secondary-button" type="button" onClick={() => begin()}>Protect one block</button></div>}
    </section>
    {open && <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && closeDialog()}><form ref={modalRef} className="task-modal time-block-modal" role="dialog" aria-modal="true" aria-labelledby="time-block-form-heading" onSubmit={(event) => void submit(event)}><div className="modal-heading"><div><p className="section-kicker">{editing ? "ADJUST THE PLAN" : "PROTECT TIME"}</p><h2 id="time-block-form-heading">{editing ? "Move or edit this block" : "Add one calm container"}</h2></div><button className="modal-close" type="button" onClick={closeDialog} aria-label="Close">×</button></div>
      <label>Linked task <span>Optional</span><select ref={initialFocusRef} value={taskId} onChange={(event) => chooseTask(event.target.value)}><option value="">Standalone block</option>{tasks.map((task) => <option value={task.id} key={task.id}>{task.title}</option>)}</select></label>
      <label>Title<input required maxLength={180} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="What are you protecting?" /></label>
      <div className="field-grid"><label>Day<input type="date" min={firstDay} max={lastDay} required value={day} onChange={(event) => setDay(event.target.value)} /></label><label>Start time<input type="time" required value={time} onChange={(event) => setTime(event.target.value)} /></label></div>
      <fieldset className="time-block-duration"><legend>Duration</legend>{TIME_BLOCK_DURATIONS.map((minutes) => <label className={duration===minutes ? "selected" : ""} key={minutes}><input type="radio" name="duration" checked={duration===minutes} onChange={() => setDuration(minutes)} />{minutes} min</label>)}<label className={duration===0 ? "selected" : ""}><input type="radio" name="duration" checked={duration===0} onChange={() => setDuration(0)} />Custom <input aria-label="Custom duration in minutes" type="number" min="5" max="720" value={customDuration} onFocus={() => setDuration(0)} onChange={(event) => setCustomDuration(Number(event.target.value))} /></label></fieldset>
      <label>Block type<select value={type} onChange={(event) => setType(event.target.value as TimeBlockType)}><option value="focus">Focus</option><option value="admin">Admin</option><option value="personal">Personal</option><option value="buffer">Buffer</option></select></label>
      <label>Helpful note <span>Optional</span><textarea maxLength={1000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="A starting cue, location, or boundary" /></label>
      {conflictInput && <div className="time-block-conflict" role="alert"><strong>This overlaps another commitment.</strong><p>You can adjust the time or keep both if the overlap is intentional.</p><button className="secondary-button" type="button" disabled={busy} onClick={() => void save({ ...conflictInput, allowOverlap: true })}>Keep both</button></div>}
      <p className="form-reassurance">Completing this block will never complete its linked task automatically.</p><div className="modal-actions"><button className="secondary-button" type="button" onClick={closeDialog}>Cancel</button><button className="primary-button compact" type="submit" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Protect time"}</button></div>
    </form></div>}
  </section>;
}

function localParts(iso: string, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:timezone }).formatToParts(new Date(iso));
  const values = Object.fromEntries(parts.map((part) => [part.type,part.value]));
  return { date:`${values.year}-${values.month}-${values.day}`, time:`${values.hour}:${values.minute}` };
}
function localDateKey(iso: string, timezone: string) { return localParts(iso,timezone).date; }
function previewBlock(input: { taskId:string|null;title:string;description:string;localStart:string;durationMinutes:number;blockType:TimeBlockType;timezone:string }, editing: TimeBlock|null): TimeBlock {
  const start = new Date(input.localStart); return { id:editing?.id ?? `preview-block-${Date.now()}`, taskId:input.taskId,title:input.title,description:input.description,startsAt:start.toISOString(),endsAt:new Date(start.getTime()+input.durationMinutes*60000).toISOString(),blockType:input.blockType,status:editing?"moved":"planned",timezone:input.timezone,version:(editing?.version??0)+1 };
}
