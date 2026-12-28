export const ACCOUNT_EXPORT_VERSION = 7;

export const ACCOUNT_SCOPED_TABLES = [
  "profiles",
  "preferences",
  "enabled_hubs",
  "areas",
  "inbox_items",
  "projects",
  "goals",
  "tasks",
  "task_occurrences",
  "calendar_events",
  "project_milestones",
  "goal_measurements",
  "habits",
  "habit_logs",
  "study_items",
  "learning_items",
  "notes",
  "journal_entries",
  "budgets",
  "transactions",
  "subscriptions",
  "workouts",
  "health_metrics",
  "health_metric_entries",
  "shopping_items",
  "recipes",
  "watch_items",
  "weekly_reviews",
  "review_items",
  "notification_rules",
  "notification_queue",
  "delivery_attempts",
  "import_jobs",
  "import_row_results",
  "support_requests",
  "task_decision_profiles",
  "focus_sessions",
] as const;

type ExportSection = Record<string, unknown>[];

export type AccountExportClient = {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): PromiseLike<{ data: unknown[] | null; error: unknown }>;
    };
  };
};

async function readRows(client: AccountExportClient, table: string, column: string, value: string): Promise<ExportSection> {
  const { data, error } = await client.from(table).select("*").eq(column, value);
  if (error) throw new Error(`Could not export ${table}`);
  return (data ?? []) as ExportSection;
}

export async function buildAccountExport(client: AccountExportClient, userId: string, accountId: string, generatedAt = new Date()) {
  const [account, memberships, ...tableResults] = await Promise.all([
    readRows(client, "accounts", "id", accountId),
    readRows(client, "account_members", "user_id", userId),
    ...ACCOUNT_SCOPED_TABLES.map((table) => readRows(client, table, "account_id", accountId)),
  ]);

  const data = Object.fromEntries(ACCOUNT_SCOPED_TABLES.map((table, index) => [table, table === "journal_entries" ? tableResults[index].filter((row) => row.deleted_at == null) : tableResults[index]]));

  return {
    exportVersion: ACCOUNT_EXPORT_VERSION,
    product: "LIFE OS",
    generatedAt: generatedAt.toISOString(),
    scope: "Authenticated account data visible through LIFE OS row-level security",
    account,
    memberships,
    data,
  };
}
