import assert from "node:assert/strict";
import test from "node:test";
import { gtdListLabel, isActionableGtdList, projectNeedsNextAction } from "../src/domain/gtd.ts";

test("GTD lists distinguish actionable work from incubated and reference material", () => {
  assert.equal(isActionableGtdList("next_action"), true);
  assert.equal(isActionableGtdList("waiting_for"), false);
  assert.equal(isActionableGtdList("someday"), false);
  assert.equal(gtdListLabel("waiting_for"), "Waiting For");
});

test("project health stays calm and requires one open next action", () => {
  assert.equal(projectNeedsNextAction({ status: "active", openNextActions: 0 }), true);
  assert.equal(projectNeedsNextAction({ status: "active", openNextActions: 1 }), false);
  assert.equal(projectNeedsNextAction({ status: "completed", openNextActions: 0 }), false);
});
