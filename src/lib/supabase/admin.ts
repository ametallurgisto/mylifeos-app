import "server-only";

import { createClient } from "@supabase/supabase-js";
import { requireSupabaseConfig } from "./config";

export function createAdminAuthClient() {
  const { url } = requireSupabaseConfig();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!secretKey) throw new Error("Supabase secret key is not configured.");

  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
