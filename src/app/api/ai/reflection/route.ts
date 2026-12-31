import { handleAiRequest } from "@/lib/ai-api-core";
import { createAdminAuthClient } from "@/lib/supabase/admin";

export function GET(request: Request) {
  return handleAiRequest(request, "reflection", { getClient: createAdminAuthClient });
}

export const POST = GET;
