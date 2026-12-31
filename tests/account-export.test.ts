import assert from "node:assert/strict";
import test from "node:test";

import { ACCOUNT_EXPORT_VERSION, ACCOUNT_SCOPED_TABLES, buildAccountExport } from "../src/lib/account-export-core.ts";

test("account export includes planner rows and API source labels without private capture data", async () => {
  const accountId = "account-1";
  const userId = "user-1";
  const calls: Array<{ table: string; column: string; value: string }> = [];
  const decisionRow = { id: "decision-1", account_id: accountId, task_id: "task-1", impact: 8, effort: 3 };
  const focusRow = { id: "focus-1", account_id: accountId, task_id: "task-1", status: "completed", planned_seconds: 300 };
  const apiRow = { id: "inbox-1", account_id: accountId, body: "Check supplies", kind: "capture", source: "api", source_label: "Phone" };
  const rows: Record<string, Array<Record<string, unknown>>> = {
    accounts: [{ id: accountId }],
    account_members: [{ account_id: accountId, user_id: userId }],
    inbox_items: [apiRow],
    capture_tokens: [{ token_hash: "private" }],
    capture_receipts: [{ dedupe_key_hash: "private" }],
    capture_account_quotas: [{ window_count: 1 }],
    task_decision_profiles: [decisionRow],
    focus_sessions: [focusRow],
    journal_entries: [{ id: "journal-live", account_id: accountId, deleted_at: null }, { id: "journal-deleted", account_id: accountId, deleted_at: "2026-10-01T00:00:00Z" }],
  };
  const supabase = {
    from(table: string) {
      return {
        select() {
          return {
            async eq(column: string, value: string) {
              calls.push({ table, column, value });
              return { data: rows[table] ?? [], error: null };
            },
          };
        },
      };
    },
  };

  const exported = await buildAccountExport(supabase, userId, accountId, new Date("2026-10-07T12:00:00Z"));

  assert.equal(ACCOUNT_EXPORT_VERSION, 7);
  assert.deepEqual(exported.data.inbox_items, [apiRow]);
  assert.doesNotMatch(JSON.stringify(exported), /capture_tokens|capture_receipts|capture_account_quotas|token_hash|dedupe_key|body_hash/);
  assert(!calls.some(({ table }) => table.includes("capture_")));
  assert.deepEqual(exported.data.task_decision_profiles, [decisionRow]);
  assert.deepEqual(exported.data.focus_sessions, [focusRow]);
  assert.deepEqual(exported.data.journal_entries, [{ id: "journal-live", account_id: accountId, deleted_at: null }]);
  assert.deepEqual(calls.find((call) => call.table === "task_decision_profiles"), { table: "task_decision_profiles", column: "account_id", value: accountId });
  for (const table of ACCOUNT_SCOPED_TABLES) {
    assert(calls.some((call) => call.table === table && call.column === "account_id" && call.value === accountId), `${table} was not queried through the account boundary`);
  }
});
