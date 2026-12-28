import "server-only";

import { createClient } from "@supabase/supabase-js";
import { requireSupabaseConfig } from "./config";

export function createAnonymousAuthClient() {
  const { url, publishableKey } = requireSupabaseConfig();
  return createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
