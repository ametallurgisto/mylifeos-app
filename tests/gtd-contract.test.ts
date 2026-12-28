import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("GTD migration provides account-bound optimistic RPC workflows", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202610040019_gtd_workflow.sql", import.meta.url), "utf8");
  assert.match(sql, /add column gtd_list/);
  assert.match(sql, /add column note_kind/);
  assert.match(sql, /process_inbox_gtd/);
  assert.match(sql, /set_task_gtd_list/);
  assert.match(sql, /create_project_next_action/);
  assert.match(sql, /complete_weekly_review_v2/);
  assert.match(sql, /for update/);
  assert.match(sql, /Expected version is required/);
  assert.match(sql, /changed in another tab/);
  assert.match(sql, /'office'.*'meetings'/);
  assert.match(sql, /Name the smallest visible next action/);
  assert.match(sql, /private\.is_account_member/);
  assert.match(sql, /revoke all on function public\.process_inbox_to_task/);
  assert.match(sql, /revoke insert, update, delete.*inbox_items.*authenticated/i);
  assert.match(sql, /revoke insert, update, delete on table public\.tasks from authenticated/i);
  assert.match(sql, /capture_inbox_item/);
  assert.match(sql, /get_gtd_project_health/);
});

test("GTD workspace includes six connected views and the current export", async () => {
  const [view, shell, actions, repository, exportCore] = await Promise.all([
    readFile(new URL("../src/components/gtd-workspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/components/today-experience.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/app/app/actions.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/repositories/supabase-planner-repository.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/lib/account-export-core.ts", import.meta.url), "utf8"),
  ]);
  for (const label of ["Process", "Next Actions", "Waiting For", "Someday/Maybe", "Projects", "Reference"]) assert.match(view, new RegExp(label));
  assert.match(view, /One decision at a time/);
  assert.match(view, /Two-minute/);
  assert.match(view, /Make next action/);
  assert.match(view, /promotionDrafts/);
  assert.match(view, /cloudMode/);
  assert.match(view, /Office/);
  assert.match(view, /Meetings/);
  assert.match(view, /Skip for now/);
  assert.match(view, /aria-live="polite"/);
  assert.match(shell, /GTD/);
  assert.match(actions, /processInboxGtd/);
  assert.match(repository, /process_inbox_gtd/);
  assert.match(exportCore, /ACCOUNT_EXPORT_VERSION = 7/);
});
