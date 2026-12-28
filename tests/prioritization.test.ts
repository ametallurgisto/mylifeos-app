import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPrioritizationSnapshot,
  classifyEffortImpact,
  classifyEisenhower,
  compareRecommendations,
  selectNeedsClarityEditor,
  selectEisenhowerBoardTasks,
  selectFullyResolvedTasks,
} from "../src/domain/prioritization.ts";

const dates = { dueAt: null, createdAt: "2026-10-01T08:00:00Z" };

test("Eisenhower classification keeps all four decisions explicit", () => {
  assert.equal(classifyEisenhower(true, true), "do_first");
  assert.equal(classifyEisenhower(false, true), "schedule");
  assert.equal(classifyEisenhower(true, false), "delegate_reduce");
  assert.equal(classifyEisenhower(false, false), "release_backlog");
  assert.equal(classifyEisenhower(null, true), "needs_clarity");
});

test("effort-impact classification preserves a neutral middle band", () => {
  assert.equal(classifyEffortImpact(9, 2), "quick_win");
  assert.equal(classifyEffortImpact(8, 8), "major_project");
  assert.equal(classifyEffortImpact(3, 2), "fill_in");
  assert.equal(classifyEffortImpact(3, 8), "consider_releasing");
  assert.equal(classifyEffortImpact(6, 5), "consider");
  assert.equal(classifyEffortImpact(null, 5), "needs_clarity");
});

test("recommendations are transparent, deterministic, and limited to three", () => {
  const snapshot = buildPrioritizationSnapshot([
    { ...dates, id: "middle", title: "Clarify launch copy", nextAction: "Open the draft", estimateMinutes: 20, energy: "Medium", scheduledFor: null, urgent: false, important: true, impact: 6, effort: 5 },
    { ...dates, id: "first", title: "Reply to launch blocker", nextAction: "Answer the open question", estimateMinutes: 10, energy: "Low", scheduledFor: null, urgent: true, important: true, impact: 9, effort: 2 },
    { ...dates, id: "third", title: "Prepare onboarding", nextAction: "Draft step one", estimateMinutes: 40, energy: "High", scheduledFor: null, urgent: false, important: true, impact: 8, effort: 8 },
    { ...dates, id: "unclear", title: "Maybe redesign settings", nextAction: "", estimateMinutes: 25, energy: "Medium", scheduledFor: null, urgent: null, important: null, impact: null, effort: null },
  ]);

  assert.deepEqual(snapshot.recommended.map((item) => item.id), ["first", "third", "middle"]);
  assert.equal(snapshot.recommended[0]?.reason, "Urgent, important, and high impact with relatively low effort.");
  assert.equal(snapshot.needsClarity.length, 1);
});

test("recommendation ties use due date, then creation time, then stable identity", () => {
  const common = { title: "Same title", nextAction: "Start", estimateMinutes: 20, energy: "Medium" as const, scheduledFor: null, urgent: false, important: true, impact: 8, effort: 5 };
  const snapshot = buildPrioritizationSnapshot([
    { ...common, id: "later-due", dueAt: "2026-10-12T09:00:00Z", createdAt: "2026-09-01T08:00:00Z" },
    { ...common, id: "earlier-created", dueAt: "2026-10-10T09:00:00Z", createdAt: "2026-09-01T08:00:00Z" },
    { ...common, id: "later-created", dueAt: "2026-10-10T09:00:00Z", createdAt: "2026-09-02T08:00:00Z" },
  ]);
  assert.deepEqual(snapshot.recommended.map((task) => task.id), ["earlier-created", "later-created", "later-due"]);
  assert(compareRecommendations(snapshot.recommended[0]!, snapshot.recommended[1]!) < 0);
});

test("the two lenses resolve independently without duplicating editable forms", () => {
  const common = { ...dates, nextAction: "Start", estimateMinutes: 20, energy: "Medium" as const, scheduledFor: null };
  const snapshot = buildPrioritizationSnapshot([
    { ...common, id: "first-unclear", title: "First unclear", urgent: true, important: true, impact: null, effort: null },
    { ...common, id: "second-unclear", title: "Second unclear", urgent: null, important: true, impact: 8, effort: 3 },
    { ...common, id: "resolved", title: "Resolved", urgent: false, important: true, impact: 8, effort: 5 },
  ]);
  assert.equal(selectNeedsClarityEditor(snapshot)?.id, "first-unclear");
  assert.deepEqual(selectEisenhowerBoardTasks(snapshot).map((task) => task.id), ["first-unclear", "resolved"]);
  assert.deepEqual(selectFullyResolvedTasks(snapshot).map((task) => task.id), ["resolved"]);
});
