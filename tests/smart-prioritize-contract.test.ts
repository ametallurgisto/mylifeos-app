import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("decision profiles are fetched only for the loaded task IDs and skip an empty IN query", async () => {
  const source = await readFile(new URL("../src/repositories/supabase-planner-repository.ts", import.meta.url), "utf8");
  assert.match(source, /if \(decisionTaskIds\.length > 0\)/);
  assert.match(source, /\.in\("task_id", decisionTaskIds\)/);
});

test("the decision editor serializes each task and exposes a task-specific disclosure name", async () => {
  const source = await readFile(new URL("../src/components/prioritize-view.tsx", import.meta.url), "utf8");
  assert.match(source, /pendingRef\.current\.has\(input\.taskId\)/);
  assert.match(source, /finally \{/);
  assert.match(source, /Review decision cues for \$\{task\.title\}/);
});
