import assert from "node:assert/strict";
import test from "node:test";

import { FOCUS_PRESETS, focusRemainingSeconds, resolveFocusDuration, transitionFocusSession, type FocusSession } from "../src/domain/focus-session.ts";

const running: FocusSession = {
  id: "session-1", taskId: "task-1", taskTitle: "Write proposal", label: "Classic focus",
  plannedSeconds: 1500, remainingSeconds: 1500, focusedSeconds: 0, status: "running", endReason: null, version: 1,
  startedAt: "2026-10-07T10:00:00Z", endsAt: "2026-10-07T10:25:00Z",
  pausedAt: null, completedAt: null, lastResumedAt: "2026-10-07T10:00:00Z", interruptionCount: 0,
};

test("locked presets and custom minutes resolve within the supported boundary", () => {
  assert.deepEqual(FOCUS_PRESETS.map((preset) => preset.seconds), [300, 1500, 3000]);
  assert.equal(resolveFocusDuration("just_start"), 300);
  assert.equal(resolveFocusDuration("classic"), 1500);
  assert.equal(resolveFocusDuration("deep"), 3000);
  assert.equal(resolveFocusDuration("custom", 1), 60);
  assert.equal(resolveFocusDuration("custom", 180), 10800);
  assert.throws(() => resolveFocusDuration("custom", 0));
  assert.throws(() => resolveFocusDuration("custom", 181));
});

test("countdown uses absolute end timestamps and never becomes negative", () => {
  assert.equal(focusRemainingSeconds(running, new Date("2026-10-07T10:10:00Z")), 900);
  assert.equal(focusRemainingSeconds(running, new Date("2026-10-07T10:30:00Z")), 0);
});

test("state transitions accumulate focused time and finish without completing a task", () => {
  const paused = transitionFocusSession(running, { type: "pause" }, new Date("2026-10-07T10:05:00Z"));
  assert.equal(paused.status, "paused");
  assert.equal(paused.remainingSeconds, 1200);
  assert.equal(paused.focusedSeconds, 300);
  const resumed = transitionFocusSession(paused, { type: "resume" }, new Date("2026-10-07T10:06:00Z"));
  assert.equal(resumed.endsAt, "2026-10-07T10:26:00.000Z");
  const finished = transitionFocusSession(resumed, { type: "finish" }, new Date("2026-10-07T10:08:00Z"));
  assert.equal(finished.status, "completed");
  assert.equal(finished.focusedSeconds, 420);
  assert.equal(finished.endReason, "finished_early");
  assert.equal(finished.completedAt, "2026-10-07T10:08:00.000Z");
  assert.equal("taskCompleted" in finished, false);
});

test("stop for now is terminal, supportive, and idempotent without inflating interruptions", () => {
  const stopped = transitionFocusSession(running, { type: "stop" }, new Date("2026-10-07T10:05:00Z"));
  assert.equal(stopped.status, "interrupted");
  assert.equal(stopped.endReason, "interrupted");
  assert.equal(stopped.focusedSeconds, 300);
  assert.equal(stopped.interruptionCount, 1);
  assert.deepEqual(transitionFocusSession(stopped, { type: "stop" }, new Date("2026-10-07T10:06:00Z")), stopped);
});

test("lazy expiry reconciles a running session to completed", () => {
  const stillRunning = transitionFocusSession(running, { type: "reconcile" }, new Date("2026-10-07T10:10:00Z"));
  assert.deepEqual(stillRunning, running);
  assert.deepEqual(transitionFocusSession(stillRunning, { type: "reconcile" }, new Date("2026-10-07T10:10:01Z")), running);
  const expired = transitionFocusSession(running, { type: "reconcile" }, new Date("2026-10-07T10:30:00Z"));
  assert.equal(expired.status, "completed");
  assert.equal(expired.remainingSeconds, 0);
  assert.equal(expired.focusedSeconds, 1500);
  assert.equal(expired.endReason, "timer_elapsed");
});
