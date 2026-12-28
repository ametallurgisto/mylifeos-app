"use client";

import { useEffect, useMemo, useState } from "react";
import { useAppearance } from "@/components/appearance-provider";
import { LifeOsIcon } from "@/components/icons";
import { buildFreshStartPlan, type ShutdownSummary } from "@/domain/daily-intelligence";
import type { Priority, ReflectionEntry } from "@/domain/planner";

const FRESH_START_WINDOWS = [
  { minutes: 60, label: "60 min", hint: "Light" },
  { minutes: 120, label: "120 min", hint: "Steady" },
  { minutes: 180, label: "180 min", hint: "Open" },
] as const;

type StartFreshModalProps = {
  open: boolean;
  priorities: Priority[];
  tomorrowDate: string | null;
  busy: boolean;
  onClose: () => void;
  onApplyFreshStart: (moveIds: string[], remainingMinutes: number) => void;
};

export function StartFreshModal({
  open,
  priorities,
  tomorrowDate,
  busy,
  onClose,
  onApplyFreshStart,
}: StartFreshModalProps) {
  const { play } = useAppearance();
  const [remainingMinutes, setRemainingMinutes] = useState<number>(120);
  const [overrideChoices, setOverrideChoices] = useState<Record<string, "keep" | "move">>({});

  useEffect(() => {
    if (!open) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        play("modalClose");
        onClose();
      }
    }
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [onClose, open, play]);

  const openPriorities = useMemo(() => priorities.filter((priority) => !priority.completed), [priorities]);
  const plan = useMemo(() => buildFreshStartPlan(priorities, remainingMinutes), [priorities, remainingMinutes]);

  if (!open) return null;

  function decisionFor(priority: Priority): "keep" | "move" {
    return overrideChoices[priority.id] ?? (plan.moveIds.includes(priority.id) ? "move" : "keep");
  }

  const moveIds = openPriorities.filter((priority) => decisionFor(priority) === "move").map((priority) => priority.id);
  const keptMinutes = openPriorities
    .filter((priority) => decisionFor(priority) === "keep")
    .reduce((sum, priority) => sum + priority.estimateMinutes, 0);

  return (
    <div
      className="modal-layer"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) {
          play("modalClose");
          onClose();
        }
      }}
    >
      <section className="capture-modal ritual-modal" role="dialog" aria-modal="true" aria-labelledby="fresh-start-heading">
        <button
          className="modal-close"
          type="button"
          onClick={() => {
            play("modalClose");
            onClose();
          }}
          aria-label="Close start fresh reset"
        >
          <LifeOsIcon name="close" size={18} />
        </button>

        <p className="section-kicker">START FRESH FROM NOW</p>
        <h2 id="fresh-start-heading">Right-size the rest of today.</h2>
        <p>Pick the honest space left in your day. Keep what fits and gently move overflow to tomorrow.</p>

        <div className="ritual-window-row" role="group" aria-label="Remaining time today">
          {FRESH_START_WINDOWS.map((windowOption) => (
            <button
              key={windowOption.minutes}
              type="button"
              className={`ritual-choice-btn ${remainingMinutes === windowOption.minutes ? "active" : ""}`}
              aria-pressed={remainingMinutes === windowOption.minutes}
              onClick={() => {
                play("toggleOn");
                setRemainingMinutes(windowOption.minutes);
                setOverrideChoices({});
              }}
            >
              <strong>{windowOption.label}</strong>
              <small>{windowOption.hint}</small>
            </button>
          ))}
        </div>

        {openPriorities.length > 0 ? (
          <>
            <p className="form-reassurance">
              Keeping {keptMinutes} min of {remainingMinutes} min · {moveIds.length} moving to{" "}
              {tomorrowDate ? tomorrowDate : "tomorrow"}.
            </p>
            <div className="ritual-task-list" role="list" aria-label="Open priorities to keep or move">
              {openPriorities.map((priority) => {
                const decision = decisionFor(priority);
                return (
                  <article className={`ritual-task-row ${decision}`} role="listitem" key={priority.id}>
                    <div className="ritual-task-copy">
                      <strong>{priority.title}</strong>
                      <small>{priority.estimateMinutes} min · {priority.energy} energy</small>
                    </div>
                    <div className="triage-actions">
                      <button
                        type="button"
                        className={`triage-btn ${decision === "keep" ? "primary" : "subtle"}`}
                        aria-pressed={decision === "keep"}
                        onClick={() => {
                          play("tap");
                          setOverrideChoices((current) => ({ ...current, [priority.id]: "keep" }));
                        }}
                      >
                        Keep today
                      </button>
                      <button
                        type="button"
                        className={`triage-btn ${decision === "move" ? "calm" : "subtle"}`}
                        aria-pressed={decision === "move"}
                        onClick={() => {
                          play("tap");
                          setOverrideChoices((current) => ({ ...current, [priority.id]: "move" }));
                        }}
                      >
                        Move to tomorrow
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        ) : (
          <div className="ritual-complete">
            <span className="ritual-complete-badge" aria-hidden="true">
              <LifeOsIcon name="check" size={24} />
            </span>
            <h3>Nothing left to reschedule.</h3>
            <p>All of Today&apos;s priorities are already handled. Switch to Gentle mode and enjoy the space.</p>
          </div>
        )}

        <div className="modal-actions">
          <button
            className="secondary-button"
            type="button"
            onClick={() => {
              play("modalClose");
              onClose();
            }}
          >
            Cancel
          </button>
          <button
            className="primary-button compact"
            type="button"
            disabled={busy}
            onClick={() => onApplyFreshStart(moveIds, remainingMinutes)}
          >
            {busy ? "Resetting…" : "Reset my day →"}
          </button>
        </div>
      </section>
    </div>
  );
}

type ShutdownRitualModalProps = {
  open: boolean;
  summary: ShutdownSummary;
  openPriorities: Priority[];
  tomorrowDate: string | null;
  existingEntry: ReflectionEntry | null;
  busy: boolean;
  onClose: () => void;
  onTaskAction: (priority: Priority, action: "done" | "tomorrow" | "backlog") => void;
  onCompleteShutdown: (payload: {
    win: string;
    tomorrow: string;
    moodRating: number | null;
    energyRating: number | null;
  }) => Promise<boolean> | boolean;
};

const RATING_SCALE = [1, 2, 3, 4, 5] as const;

export function ShutdownRitualModal(props: ShutdownRitualModalProps) {
  if (!props.open) return null;
  return <ShutdownRitualBody key={props.existingEntry?.id ?? "new"} {...props} />;
}

function ShutdownRitualBody({
  summary,
  openPriorities,
  tomorrowDate,
  existingEntry,
  busy,
  onClose,
  onTaskAction,
  onCompleteShutdown,
}: ShutdownRitualModalProps) {
  const { play } = useAppearance();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [completed, setCompleted] = useState(false);
  const [win, setWin] = useState(() => existingEntry?.win ?? "");
  const [tomorrow, setTomorrow] = useState(() => existingEntry?.tomorrow ?? "");
  const [moodRating, setMoodRating] = useState<number | null>(() => existingEntry?.moodRating ?? null);
  const [energyRating, setEnergyRating] = useState<number | null>(() => existingEntry?.energyRating ?? null);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        play("modalClose");
        onClose();
      }
    }
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [onClose, play]);

  async function finishShutdown() {
    const ok = await onCompleteShutdown({
      win: win.trim(),
      tomorrow: tomorrow.trim(),
      moodRating,
      energyRating,
    });
    if (ok) setCompleted(true);
  }

  return (
    <div
      className="modal-layer"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) {
          play("modalClose");
          onClose();
        }
      }}
    >
      <section className="capture-modal ritual-modal" role="dialog" aria-modal="true" aria-labelledby="shutdown-heading">
        <button
          className="modal-close"
          type="button"
          onClick={() => {
            play("modalClose");
            onClose();
          }}
          aria-label="Close evening shutdown"
        >
          <LifeOsIcon name="close" size={18} />
        </button>

        {completed ? (
          <div className="ritual-complete">
            <span className="ritual-complete-badge" aria-hidden="true">
              <LifeOsIcon name="check" size={26} />
            </span>
            <p className="section-kicker">SHUTDOWN COMPLETE</p>
            <h2 id="shutdown-heading">Day closed. Rest easy.</h2>
            <p>Your win and tomorrow&apos;s gentle first step are tucked safely into your Daily Journal.</p>
            <div className="modal-actions">
              <button
                className="primary-button compact"
                type="button"
                onClick={() => {
                  play("tap");
                  onClose();
                }}
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="section-kicker">60-SECOND SHUTDOWN</p>
            <h2 id="shutdown-heading">Close today gently.</h2>
            <p>Three quick steps to put work down cleanly and set tomorrow up softly.</p>

            <div className="ritual-steps" role="list" aria-label="Shutdown steps">
              {([
                [1, "1. Acknowledge"],
                [2, "2. Loose ends"],
                [3, "3. Close day"],
              ] as const).map(([index, label]) => (
                <span
                  key={index}
                  role="listitem"
                  className={`ritual-step-pill ${step === index ? "active" : step > index ? "done" : ""}`}
                >
                  {label}
                </span>
              ))}
            </div>

            {step === 1 && (
              <div>
                <div className="ritual-stats-grid">
                  <article>
                    <strong>{summary.completedCount}</strong>
                    <small>completed</small>
                  </article>
                  <article>
                    <strong>{summary.focusedMinutesToday}m</strong>
                    <small>focused</small>
                  </article>
                  <article>
                    <strong>{summary.routinesHonoredToday}/{summary.routinesTotal}</strong>
                    <small>rhythms honored</small>
                  </article>
                </div>
                <label htmlFor="shutdown-win">One win worth keeping</label>
                <input
                  id="shutdown-win"
                  autoFocus
                  maxLength={1000}
                  value={win}
                  onChange={(event) => setWin(event.target.value)}
                  placeholder={summary.suggestedWin}
                />
                <div className="modal-actions">
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => {
                      play("modalClose");
                      onClose();
                    }}
                  >
                    Later
                  </button>
                  <button
                    className="primary-button compact"
                    type="button"
                    onClick={() => {
                      play("tap");
                      setStep(2);
                    }}
                  >
                    Next →
                  </button>
                </div>
              </div>
            )}

            {step === 2 && (
              <div>
                {openPriorities.length > 0 ? (
                  <div className="ritual-task-list" role="list" aria-label="Remaining priorities">
                    {openPriorities.map((priority) => (
                      <article className="ritual-task-row" role="listitem" key={priority.id}>
                        <div className="ritual-task-copy">
                          <strong>{priority.title}</strong>
                          <small>{priority.estimateMinutes} min · {priority.energy} energy</small>
                        </div>
                        <div className="triage-actions">
                          <button
                            type="button"
                            className="triage-btn primary"
                            disabled={busy}
                            onClick={() => onTaskAction(priority, "done")}
                          >
                            Done
                          </button>
                          {tomorrowDate && (
                            <button
                              type="button"
                              className="triage-btn calm"
                              disabled={busy}
                              onClick={() => onTaskAction(priority, "tomorrow")}
                            >
                              Tomorrow
                            </button>
                          )}
                          <button
                            type="button"
                            className="triage-btn subtle"
                            disabled={busy}
                            onClick={() => onTaskAction(priority, "backlog")}
                          >
                            Backlog
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="ritual-complete">
                    <span className="ritual-complete-badge" aria-hidden="true">
                      <LifeOsIcon name="check" size={22} />
                    </span>
                    <p>All Today priorities are handled.</p>
                  </div>
                )}
                <div className="modal-actions">
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => {
                      play("tap");
                      setStep(1);
                    }}
                  >
                    ← Back
                  </button>
                  <button
                    className="primary-button compact"
                    type="button"
                    onClick={() => {
                      play("tap");
                      setStep(3);
                    }}
                  >
                    Next →
                  </button>
                </div>
              </div>
            )}

            {step === 3 && (
              <div>
                <label htmlFor="shutdown-tomorrow">Tomorrow&apos;s gentle first step</label>
                <input
                  id="shutdown-tomorrow"
                  autoFocus
                  maxLength={1500}
                  value={tomorrow}
                  onChange={(event) => setTomorrow(event.target.value)}
                  placeholder="One calm anchor to start with tomorrow"
                />

                <div className="ritual-rating-group">
                  <span>Mood (optional)</span>
                  <div className="ritual-rating-row" role="group" aria-label="Mood rating">
                    {RATING_SCALE.map((value) => (
                      <button
                        key={value}
                        type="button"
                        className={`ritual-rating-btn ${moodRating === value ? "selected" : ""}`}
                        aria-pressed={moodRating === value}
                        onClick={() => {
                          play("tap");
                          setMoodRating((current) => (current === value ? null : value));
                        }}
                      >
                        {value}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="ritual-rating-group">
                  <span>Energy (optional)</span>
                  <div className="ritual-rating-row" role="group" aria-label="Energy rating">
                    {RATING_SCALE.map((value) => (
                      <button
                        key={value}
                        type="button"
                        className={`ritual-rating-btn ${energyRating === value ? "selected" : ""}`}
                        aria-pressed={energyRating === value}
                        onClick={() => {
                          play("tap");
                          setEnergyRating((current) => (current === value ? null : value));
                        }}
                      >
                        {value}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="modal-actions">
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => {
                      play("tap");
                      setStep(2);
                    }}
                  >
                    ← Back
                  </button>
                  <button
                    className="primary-button compact"
                    type="button"
                    disabled={busy}
                    onClick={() => void finishShutdown()}
                  >
                    {busy ? "Closing…" : "Close today"}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
