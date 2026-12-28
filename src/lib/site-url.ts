import "server-only";

export function getSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const candidate = configured || (process.env.NODE_ENV === "development" ? "http://localhost:3000" : "");

  if (!candidate) throw new Error("NEXT_PUBLIC_SITE_URL is required in production.");

  const url = new URL(candidate);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !local) throw new Error("NEXT_PUBLIC_SITE_URL must use HTTPS in production.");

  return url.origin;
}
