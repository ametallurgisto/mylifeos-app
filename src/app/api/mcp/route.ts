import { handleMcpRequest, mcpMethodNotAllowed } from "@/lib/mcp-server-core";
import { createAdminAuthClient } from "@/lib/supabase/admin";

export const GET = mcpMethodNotAllowed;

export function POST(request: Request) {
  const configured = [...(process.env.ALLOWED_ORIGINS ?? "").split(","), process.env.NEXT_PUBLIC_SITE_URL];
  if (process.env.NODE_ENV === "development") configured.push("http://localhost:3000", "http://127.0.0.1:3000");
  const allowedOrigins = configured.flatMap((value) => {
    if (!value?.trim()) return [];
    try {
      const url = new URL(value.trim());
      return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password &&
        url.pathname === "/" && !url.search && !url.hash ? [url.origin] : [];
    } catch {
      return [];
    }
  });
  return handleMcpRequest(request, { getClient: createAdminAuthClient, allowedOrigins });
}
