import { handleCaptureRequest } from "@/lib/capture-api-core";
import { createAdminAuthClient } from "@/lib/supabase/admin";

export function POST(request: Request) {
  return handleCaptureRequest(request, { getClient: createAdminAuthClient });
}
