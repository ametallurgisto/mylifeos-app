import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");

test("daily journal migration uses account-bound RPC-only optimistic mutations", async () => {
  const sql = await readFile(join(root, "supabase/migrations/202610040020_daily_journal.sql"), "utf8");
  assert.match(sql, /save_daily_journal/);
  assert.match(sql, /p_expected_version/);
  assert.match(sql, /private\.is_account_member/);
  assert.match(sql, /revoke (insert|all)[\s\S]*journal_entries/i);
  assert.match(sql, /revoke (update|all)[\s\S]*journal_entries/i);
  assert.match(sql, /revoke (delete|all)[\s\S]*journal_entries/i);
  assert.match(sql, /journal entry changed in another session/i);
  assert.match(sql, /delete from public\.journal_entries/i);
  assert.doesNotMatch(sql, /set deleted_at[\s\S]*p_expected_version/i);
});

test("journal UI has three views, autosave status, and no client content persistence", async () => {
  const ui = await readFile(join(root, "src/components/journal-workspace.tsx"), "utf8");
  const repository = await readFile(join(root, "src/repositories/supabase-planner-repository.ts"), "utf8");
  assert.match(ui, /Today/);
  assert.match(ui, /Past Entries/);
  assert.match(ui, /Patterns/);
  assert.match(ui, /Saving/);
  assert.match(ui, /Saved/);
  assert.doesNotMatch(ui, /localStorage|sessionStorage|URLSearchParams/);
  assert.match(ui, /History is showing the newest 180 entries/);
  assert.match(ui, /Quick mood/);
  assert.match(ui, /Quick energy/);
  assert.match(repository, /recentEntries: entries/);
  assert.doesNotMatch(repository, /recentEntries: entries\.slice\(0, 14\)/);
  assert.match(repository, /count: "exact"/);
});
