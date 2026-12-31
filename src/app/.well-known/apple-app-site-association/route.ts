import { defaultAppleBundleId } from "../../../lib/apple-revocation.ts";

export function GET() {
  const teamId = process.env.APPLE_TEAM_ID?.trim();
  const bundleId = process.env.APPLE_BUNDLE_ID?.trim() || defaultAppleBundleId;
  const apps = teamId && /^[A-Z0-9]{10}$/.test(teamId) ? [teamId + "." + bundleId] : [];
  const details = apps.length ? [{ appIDs: apps, components: [{ "/": "/auth/callback" }, { "/": "/app/*" }] }] : [];
  return Response.json({ applinks: { details }, webcredentials: { apps } }, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
