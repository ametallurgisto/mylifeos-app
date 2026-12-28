import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Time Blocking is RPC-only and preserves released history", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202610040018_time_blocking.sql", import.meta.url), "utf8");
  assert.match(sql, /revoke insert, update, delete on table public\.calendar_events from authenticated/i);
  assert.match(sql, /create_time_block/);
  assert.match(sql, /update_time_block/);
  assert.match(sql, /set_time_block_status/);
  assert.match(sql, /release_time_block/);
  assert.match(sql, /p_allow_overlap boolean default false/);
  assert.match(sql, /Time block overlaps another commitment/);
  assert.match(sql, /released_at/);
  assert.match(sql, /external_id is not null/i);
  assert.match(sql, /local time happens twice because the clock changes/i);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /generate_series\(result-interval '4 hours'/);
  assert.match(sql, /Choose a day in the currently loaded week/);
  assert.match(sql, /p_expected_version is null/);
  assert.match(sql, /p_allow_overlap is null/);
});

test("Time Blocking has navigation, calm language, focus handoff, search, and current export", async () => {
  const [view, shell, actions, search, exportCore, repository] = await Promise.all([
    readFile(new URL("../src/components/time-blocking-view.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/components/today-experience.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/app/app/actions.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/domain/search.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/lib/account-export-core.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/repositories/supabase-planner-repository.ts", import.meta.url), "utf8"),
  ]);
  assert.match(view, /Open space is healthy capacity/);
  assert.match(view, /Keep both/);
  assert.match(view, /Start focus/);
  assert.match(view, /aria-live="polite"/);
  assert.match(view, /initialFocusRef\.current\?\.focus/);
  assert.match(view, /event\.key === "Escape"/);
  assert.match(view, /event\.key !== "Tab"/);
  assert.match(view, /returnFocusRef\.current\?\.focus/);
  assert.match(view, /min=\{firstDay\}/);
  assert.match(view, /max=\{lastDay\}/);
  assert.match(shell, /Time blocks/);
  assert.match(actions, /createTimeBlock/);
  assert.match(search, /"time-blocks"/);
  assert.match(exportCore, /ACCOUNT_EXPORT_VERSION = 7/);
  assert.match(repository, /\.select\("id,task_id,title,starts_at,ends_at,all_day,source,block_status"\)/);
});
