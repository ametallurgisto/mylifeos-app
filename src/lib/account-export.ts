import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { buildAccountExport as buildAccountExportCore } from "@/lib/account-export-core";
import type { AccountExportClient } from "@/lib/account-export-core";

export { ACCOUNT_EXPORT_VERSION, ACCOUNT_SCOPED_TABLES } from "@/lib/account-export-core";

export function buildAccountExport(supabase: SupabaseClient, userId: string, accountId: string) {
  return buildAccountExportCore(supabase as unknown as AccountExportClient, userId, accountId);
}
