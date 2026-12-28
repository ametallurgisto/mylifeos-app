"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { finishFocusSession, interruptFocusSession, pauseFocusSession, reconcileFocusSession, resumeFocusSession, savePriorityCompletion, startFocusSession } from "@/app/app/actions";
import { useAppearance } from "@/components/appearance-provider";
import { LifeOsIcon } from "@/components/icons";
import { FocusHaloSvg, GlassSpotlightCard } from "@/components/motion-primitives";
import { FOCUS_PRESETS, focusRemainingSeconds, type FocusPresetKey, type FocusSession, type FocusSnapshot } from "@/domain/focus-session";
import type { PrioritizedTask } from "@/domain/prioritization";

type ActionResult = { ok: boolean; message: string; stale?: boolean; session?: FocusSession };

export function FocusSessionView({ focus, tasks, preselectedTaskId, cloudMode, recommendedPreset, onParkThought, onNotice, onReturnToday }: {
  focus: FocusSnapshot; tasks: PrioritizedTask[]; preselectedTaskId: string | null; cloudMode: boolean;
  recommendedPreset?: FocusPresetKey;
  onParkThought?: (text: string) => Promise<boolean> | boolean | void;
  onNotice: (message: string) => void; onReturnToday: () => void;
}) {
  const router = useRouter();
  const { play } = useAppearance();
  const [chosenTaskId, setTaskId] = useState(() => validFocusTaskId(preselectedTaskId, tasks));
  const [preset, setPreset] = useState<FocusPresetKey>(recommendedPreset ?? "classic");
  const [customMinutes, setCustomMinutes] = useState(30);
  const [busy, setBusy] = useState(false);
  const [interruptionNote, setInterruptionNote] = useState("");
  const [parkDraft, setParkDraft] = useState("");
  const [parkedThoughts, setParkedThoughts] = useState<string[]>([]);
  const [parking, setParking] = useState(false);
  const [previewCurrent, setPreviewCurrent] = useState<FocusSession | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [completion, setCompletion] = useState<FocusSession | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const expiryAttemptRef = useRef(0);
  const current = cloudMode ? focus.current : previewCurrent;
  const taskId = tasks.some((task) => task.id === chosenTaskId) ? chosenTaskId : validFocusTaskId(preselectedTaskId, tasks);

  useEffect(() => {
    expiryAttemptRef.current = 0;
    if (current?.status !== "running") return;
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [current?.id, current?.status]);

  const remaining = current ? focusRemainingSeconds(current, now) : 0;
  const reconcileWithRetry = useCallback(async (session: FocusSession) => {
    if (!cloudMode) {
      const doneSession: FocusSession = {
        ...session,
        status: "completed",
        endReason: "timer_elapsed",
        remainingSeconds: 0,
        focusedSeconds: session.plannedSeconds,
        endsAt: null,
        completedAt: new Date().toISOString(),
        version: session.version + 1,
      };
      setPreviewCurrent(null);
      setCompletion(doneSession);
      play("focusComplete");
      setAnnouncement("Focus block complete. Choose what happens next.");
      onNotice("Preview focus block complete. Task remains open until you decide.");
      return;
    }
    let lastMessage = "The timer could not be confirmed. Refresh to recover its current state.";
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      expiryAttemptRef.current = attempt;
      const result = await reconcileFocusSession({ sessionId: session.id, expectedVersion: session.version });
      lastMessage = result.message;
      if (result.ok && result.session && (result.session.status === "completed" || result.session.status === "interrupted")) {
        setCompletion(result.session);
        play("focusComplete");
        setAnnouncement("Focus block complete. Choose what happens next.");
        onNotice(result.message);
        router.refresh();
        return;
      }
      if (attempt === 1) await new Promise<void>((resolve) => window.setTimeout(resolve, 800));
    }
    if (lastMessage === "Focus time is still running.") {
      window.setTimeout(() => {
        expiryAttemptRef.current = 0;
        setNow(new Date());
      }, 1000);
      return;
    }
    setAnnouncement("The timer could not be confirmed. Refresh to recover its current state.");
    onNotice(lastMessage);
  }, [cloudMode, onNotice, play, router]);

  useEffect(() => {
    if (!current || current.status !== "running" || remaining > 0 || expiryAttemptRef.current > 0) return;
    void reconcileWithRetry(current);
  }, [current, reconcileWithRetry, remaining]);

  useEffect(() => {
    const original = document.title;
    if (current) {
      const minutes = Math.floor(remaining / 60).toString().padStart(2, "0");
      const seconds = (remaining % 60).toString().padStart(2, "0");
      document.title = `${minutes}:${seconds} · ${current.taskTitle} | LIFE OS`;
    } else if (completion) document.title = `Focus complete · ${completion.taskTitle} | LIFE OS`;
    return () => { document.title = original; };
  }, [completion, current, remaining]);

  const selectedTask = useMemo(() => tasks.find((task) => task.id === taskId), [taskId, tasks]);
  const mutation = current ? { sessionId: current.id, expectedVersion: current.version } : null;

  async function run(action: () => Promise<ActionResult>) {
    if (busy) return null;
    if (!cloudMode) { onNotice("Focus controls are ready in this preview. Sign in to save a live session."); return null; }
    setBusy(true);
    try {
      const result = await action();
      onNotice(result.message);
      setAnnouncement(result.message);
      if (result.ok && result.session && (result.session.status === "completed" || result.session.status === "interrupted")) setCompletion(result.session);
      if (result.ok) router.refresh();
      return result;
    } catch {
      const message = "The connection paused. Your focus session is still safe—please refresh and try again.";
      onNotice(message); setAnnouncement(message);
      return null;
    } finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!taskId) { onNotice("Choose an open task before starting focus."); return; }
    play("focusStart");
    setCompletion(null); setResetOpen(false); setParkedThoughts([]);
    if (!cloudMode) {
      const chosenOption = FOCUS_PRESETS.find((option) => option.key === preset);
      const minutes = preset === "custom" ? Math.max(1, Math.min(180, customMinutes || 25)) : chosenOption?.minutes ?? 25;
      const plannedSeconds = minutes * 60;
      const startedAt = new Date().toISOString();
      const previewSession: FocusSession = {
        id: `preview-focus-${Date.now()}`,
        taskId,
        taskTitle: selectedTask?.title ?? "Focus block",
        label: preset === "custom" ? "Custom focus" : chosenOption?.label ?? "Classic focus",
        plannedSeconds,
        remainingSeconds: plannedSeconds,
        focusedSeconds: 0,
        status: "running",
        endReason: null,
        version: 1,
        startedAt,
        endsAt: new Date(Date.now() + plannedSeconds * 1000).toISOString(),
        pausedAt: null,
        lastResumedAt: startedAt,
        completedAt: null,
        interruptionCount: 0,
      };
      setPreviewCurrent(previewSession);
      setNow(new Date());
      setAnnouncement("Preview focus session started.");
      onNotice("Preview focus session running. Park distractions anytime without stopping.");
      return;
    }
    void run(() => startFocusSession({ taskId, preset, customMinutes: preset === "custom" ? customMinutes : null }));
  }

  async function handleParkThought(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = parkDraft.trim();
    if (!trimmed || parking) return;
    setParking(true);
    try {
      const result = onParkThought ? await onParkThought(trimmed) : true;
      if (result === false) return;
      setParkedThoughts((items) => [trimmed, ...items]);
      setParkDraft("");
      play("capture");
      setAnnouncement("Parked safely in Inbox.");
    } finally {
      setParking(false);
    }
  }

  function previewPause() {
    if (!previewCurrent) return;
    const rem = focusRemainingSeconds(previewCurrent, new Date());
    setPreviewCurrent({
      ...previewCurrent,
      status: "paused",
      remainingSeconds: rem,
      focusedSeconds: Math.max(0, previewCurrent.plannedSeconds - rem),
      pausedAt: new Date().toISOString(),
      endsAt: null,
      version: previewCurrent.version + 1,
    });
  }

  function previewResume() {
    if (!previewCurrent) return;
    const resumedAt = new Date().toISOString();
    setPreviewCurrent({
      ...previewCurrent,
      status: "running",
      lastResumedAt: resumedAt,
      pausedAt: null,
      endsAt: new Date(Date.now() + previewCurrent.remainingSeconds * 1000).toISOString(),
      version: previewCurrent.version + 1,
    });
    setNow(new Date());
  }

  function previewFinish() {
    if (!previewCurrent) return;
    const rem = focusRemainingSeconds(previewCurrent, new Date());
    const finished: FocusSession = {
      ...previewCurrent,
      status: "completed",
      endReason: "finished_early",
      remainingSeconds: rem,
      focusedSeconds: Math.max(0, previewCurrent.plannedSeconds - rem),
      endsAt: null,
      completedAt: new Date().toISOString(),
      version: previewCurrent.version + 1,
    };
    setPreviewCurrent(null);
    setCompletion(finished);
    setAnnouncement("Focus block finished. Task completion remains under your control.");
  }

  function previewStop() {
    if (!previewCurrent) return;
    const rem = focusRemainingSeconds(previewCurrent, new Date());
    const stopped: FocusSession = {
      ...previewCurrent,
      status: "interrupted",
      endReason: "interrupted",
      remainingSeconds: rem,
      focusedSeconds: Math.max(0, previewCurrent.plannedSeconds - rem),
      endsAt: null,
      completedAt: new Date().toISOString(),
      interruptionCount: previewCurrent.interruptionCount + 1,
      version: previewCurrent.version + 1,
    };
    setPreviewCurrent(null);
    setInterruptionNote("");
    setCompletion(stopped);
    setAnnouncement("You stopped with intention.");
  }

  async function markTaskComplete() {
    if (!completion?.taskId) return;
    const completedTaskId = completion.taskId;
    play("complete");
    if (!cloudMode) {
      setTaskId(tasks.find((task) => task.id !== completedTaskId)?.id ?? "");
      setCompletion(null);
      setResetOpen(false);
      onNotice("Task noted as complete in this preview.");
      return;
    }
    const result = await run(() => savePriorityCompletion(completedTaskId, true));
    if (!result?.ok) return;
    setTaskId(tasks.find((task) => task.id !== completedTaskId)?.id ?? "");
    setCompletion(null);
    setResetOpen(false);
  }

  return <section className="focus-view" aria-labelledby="focus-view-heading">
    <p className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</p>
    <div className="focus-hero"><div><p className="section-kicker">FOCUS SESSIONS</p><h2 id="focus-view-heading">One task. One honest block of time.</h2><p>Choose a short container, pause when life interrupts, and return without losing your place.</p></div><div className="focus-permission"><span aria-hidden="true"><LifeOsIcon name="focus" size={18} /></span><div><strong>The task stays separate.</strong><p>Finishing a timer never completes your task automatically.</p></div></div></div>

    {current && mutation ? <CurrentSession session={current} remaining={remaining} busy={busy} note={interruptionNote} setNote={setInterruptionNote}
      parkDraft={parkDraft} setParkDraft={setParkDraft} parkedThoughts={parkedThoughts} parking={parking} onParkThought={(event) => void handleParkThought(event)}
      onPause={() => { play("toggleOff"); if (!cloudMode) previewPause(); else void run(() => pauseFocusSession(mutation)); }}
      onResume={() => { play("toggleOn"); if (!cloudMode) previewResume(); else void run(() => resumeFocusSession(mutation)); }}
      onFinish={() => { play("focusComplete"); if (!cloudMode) previewFinish(); else void run(() => finishFocusSession(mutation)); }}
      onStop={() => { play("toggleOff"); if (!cloudMode) previewStop(); else void run(async () => { const result = await interruptFocusSession(mutation, interruptionNote); if (result.ok) setInterruptionNote(""); return result; }); }} />
    : completion ? <CompletionPanel session={completion} busy={busy} resetOpen={resetOpen} onComplete={() => void markTaskComplete()} onAgain={() => { play("tap"); setTaskId(completion.taskId ?? tasks[0]?.id ?? ""); setCompletion(null); setResetOpen(false); }} onReset={() => { play("toggleOn"); setResetOpen(true); }} onReturn={() => { play("tap"); onReturnToday(); }} />
    : <form className="panel focus-setup" onSubmit={submit}>
      <div className="focus-section-heading"><div><p className="section-kicker">START WHERE YOU ARE</p><h3>Set a gentle boundary</h3></div><span>No notification permission needed</span></div>
      <label className="focus-task-label" htmlFor="focus-task">Choose an open task</label>
      <select id="focus-task" required value={taskId} onChange={(event) => setTaskId(event.target.value)}><option value="" disabled>Choose a task</option>{tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}</select>
      {selectedTask && <p className="focus-next-action"><strong>Next visible step:</strong> {selectedTask.nextAction || "Choose the smallest action you can see."}</p>}
      <fieldset className="focus-presets"><legend>Choose a focus length</legend>
        {FOCUS_PRESETS.map((option) => <label className={preset === option.key ? "focus-preset-card selected" : "focus-preset-card"} key={option.key}><input className="focus-preset-radio" type="radio" name="focus-preset" value={option.key} checked={preset === option.key} onChange={() => { play("toggleOn"); setPreset(option.key); }} /><span className="focus-radio-ring" aria-hidden="true" /><span><strong>{option.minutes}</strong><small>minutes</small></span><b>{option.label}</b></label>)}
        <div className={`focus-custom ${preset === "custom" ? "selected" : ""}`}><label className="focus-custom-choice"><input className="focus-preset-radio" type="radio" name="focus-preset" value="custom" checked={preset === "custom"} onChange={() => { play("toggleOn"); setPreset("custom"); }} /><span className="focus-radio-ring" aria-hidden="true" /><span><strong>Custom focus</strong><small>Choose from 1–180 minutes</small></span></label><label className="focus-custom-minutes" htmlFor="custom-focus-minutes">Minutes<input id="custom-focus-minutes" type="number" min="1" max="180" required={preset === "custom"} value={customMinutes} onFocus={() => setPreset("custom")} onChange={(event) => setCustomMinutes(Number(event.target.value))} /></label></div>
      </fieldset>
      <button className="primary-button focus-start" type="submit" disabled={busy || tasks.length === 0}>{tasks.length === 0 ? "Add an open task first" : busy ? "Starting…" : "Start focus session"} <LifeOsIcon name="arrowRight" size={16} /></button>
    </form>}

    <section className="panel focus-history" aria-labelledby="focus-history-heading"><div className="focus-section-heading"><div><p className="section-kicker">RECENT SESSIONS</p><h3 id="focus-history-heading">Proof that returning counts</h3></div><span>{focus.recent.length} recent</span></div>{focus.recent.length ? <ol>{focus.recent.map((session) => <li key={session.id}><span aria-hidden="true">{session.status === "interrupted" ? "↗" : "✓"}</span><div><strong>{session.taskTitle}</strong><small>{session.label} · {formatFocusedTime(session.focusedSeconds)} focused{session.status === "interrupted" ? " · stopped for now" : ""}</small></div></li>)}</ol> : <p className="empty-state">Your finished sessions will appear here. Starting small still counts.</p>}</section>
  </section>;
}

function CurrentSession({ session, remaining, busy, note, setNote, parkDraft, setParkDraft, parkedThoughts, parking, onParkThought, onPause, onResume, onFinish, onStop }: {
  session: FocusSession; remaining: number; busy: boolean; note: string; setNote: (value: string) => void;
  parkDraft: string; setParkDraft: (value: string) => void; parkedThoughts: string[]; parking: boolean;
  onParkThought: (event: FormEvent<HTMLFormElement>) => void;
  onPause: () => void; onResume: () => void; onFinish: () => void; onStop: () => void;
}) {
  const minutes = Math.floor(remaining / 60).toString().padStart(2,"0"); const seconds = (remaining%60).toString().padStart(2,"0");
  const percent = session.plannedSeconds ? Math.max(0,Math.min(100,Math.round((remaining/session.plannedSeconds)*100))) : 0;
  return <GlassSpotlightCard as="section" className={`panel focus-current ${session.status}`} aria-labelledby="current-focus-heading">
    <div className="focus-current-copy"><p className="section-kicker">{session.status === "paused" ? "PAUSED, NOT LOST" : "FOCUSING NOW"}</p><h3 id="current-focus-heading">{session.taskTitle}</h3><p>{session.label} · Task completion remains under your control.</p></div>
    <FocusHaloSvg percent={percent} minutes={minutes} seconds={seconds} status={session.status} />
    <div className="focus-controls">{session.status === "running" ? <button className="secondary-button" type="button" disabled={busy} onClick={onPause}><LifeOsIcon name="pause" size={14} /> Pause</button> : <button className="primary-button compact" type="button" disabled={busy} onClick={onResume}><LifeOsIcon name="play" size={14} /> Resume</button>}<button className="secondary-button" type="button" disabled={busy} onClick={onFinish}>Finish focus</button></div>

    <div className="focus-parking" aria-label="Distraction parking lot">
      <div className="focus-parking-head">
        <p className="section-kicker">DISTRACTION PARKING LOT</p>
        <span className="focus-parking-count">{parkedThoughts.length} parked</span>
      </div>
      <form className="focus-parking-form" onSubmit={onParkThought}>
        <input
          aria-label="Park a stray thought without pausing"
          value={parkDraft}
          maxLength={400}
          onChange={(event) => setParkDraft(event.target.value)}
          placeholder="Park a stray thought straight to Inbox without pausing…"
        />
        <button type="submit" disabled={parking || !parkDraft.trim()}>{parking ? "Parking…" : "Park"}</button>
      </form>
      {parkedThoughts.length > 0 && (
        <ul className="focus-parking-list" aria-label="Thoughts parked during this session">
          {parkedThoughts.map((thought, index) => (
            <li className="focus-parked-chip" key={`${thought}-${index}`}>✓ {thought}</li>
          ))}
        </ul>
      )}
    </div>

    <div className="focus-interruption"><label htmlFor="interruption-note">Need to stop for now? <span>Note is optional</span></label><div><input id="interruption-note" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="What pulled your attention?" /><button type="button" disabled={busy} onClick={onStop}>Stop for now</button></div><p>Stopping is not failing. This block will be saved as interrupted, and you can choose a fresh start later.</p></div>
  </GlassSpotlightCard>;
}

function CompletionPanel({ session, busy, resetOpen, onComplete, onAgain, onReset, onReturn }: { session: FocusSession; busy: boolean; resetOpen: boolean; onComplete: () => void; onAgain: () => void; onReset: () => void; onReturn: () => void }) {
  return <GlassSpotlightCard as="section" className="panel focus-completion" aria-labelledby="focus-complete-heading"><span className="focus-complete-mark" aria-hidden="true"><LifeOsIcon name="check" size={26} /></span><p className="section-kicker">{session.status === "interrupted" ? "SAVED FOR LATER" : "FOCUS BLOCK COMPLETE"}</p><h3 id="focus-complete-heading">{session.status === "interrupted" ? "You stopped with intention." : "You gave this task real attention."}</h3><p><strong>{session.taskTitle}</strong> · {formatFocusedTime(session.focusedSeconds)} focused. The task is still open until you decide otherwise.</p>{resetOpen ? <div className="focus-reset" role="status"><strong>Five-minute reset</strong><p>Stand up, drink water, look away from the screen, or simply breathe. No timer has started.</p><button className="secondary-button" type="button" onClick={onReturn}>Return to Today when ready</button></div> : <div className="focus-completion-actions"><button className="primary-button compact" type="button" disabled={busy || !session.taskId} onClick={onComplete}>Mark task complete</button><button className="secondary-button" type="button" onClick={onAgain}>Focus again</button><button className="secondary-button" type="button" onClick={onReset}>Take a five-minute reset</button><button className="text-button" type="button" onClick={onReturn}>Return to Today</button></div>}</GlassSpotlightCard>;
}

function formatFocusedTime(seconds: number) {
  if (seconds < 60) return `${seconds} sec`;
  const minutes = Math.floor(seconds / 60); const remainder = seconds % 60;
  return remainder ? `${minutes} min ${remainder} sec` : `${minutes} min`;
}

function validFocusTaskId(preselectedTaskId: string | null, tasks: PrioritizedTask[]) {
  return preselectedTaskId && tasks.some((task) => task.id === preselectedTaskId) ? preselectedTaskId : tasks[0]?.id ?? "";
}
