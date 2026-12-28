import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Focus Sessions exposes the approved recovery and completion controls", async () => {
  const source = await readFile(new URL("../src/components/focus-session-view.tsx", import.meta.url), "utf8");
  assert.match(source, /Stop for now/);
  assert.match(source, /Mark task complete/);
  assert.match(source, /Focus again/);
  assert.match(source, /Take a five-minute reset/);
  assert.match(source, /Return to Today/);
  assert.match(source, /aria-live="polite"/);
  assert.match(source, /document\.title = `\$\{minutes\}:\$\{seconds\}/);
});

test("Focus starts require a task and Prioritize can hand one to Focus", async () => {
  const actions = await readFile(new URL("../src/app/app/actions.ts", import.meta.url), "utf8");
  const focusView = await readFile(new URL("../src/components/focus-session-view.tsx", import.meta.url), "utf8");
  const prioritizeView = await readFile(new URL("../src/components/prioritize-view.tsx", import.meta.url), "utf8");
  assert.match(actions, /taskId: z\.string\(\)\.uuid\(\)/);
  assert.match(focusView, /Choose an open task/);
  assert.match(focusView, /tasks\.some\(\(task\) => task\.id === preselectedTaskId\)/);
  assert.match(prioritizeView, /Start focus on this task/);
});
