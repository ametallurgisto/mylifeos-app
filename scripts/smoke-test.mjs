const baseUrl = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");

async function check(path, expectedStatuses, requiredText, requiredHeaders = {}, method = "GET", json) {
  const response = await fetch(`${baseUrl}${path}`, {
    method, redirect: "manual", signal: AbortSignal.timeout(8000),
    ...(json && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(json) }),
  });
  if (!expectedStatuses.includes(response.status)) throw new Error(`${path} returned ${response.status}`);
  const body = await response.text();
  if (requiredText && !body.includes(requiredText)) throw new Error(`${path} did not contain ${requiredText}`);
  for (const [name, value] of Object.entries(requiredHeaders)) {
    const actual = response.headers.get(name);
    if (value instanceof RegExp ? !value.test(actual ?? "") : actual !== value) {
      throw new Error(`${path} is missing the expected ${name} header`);
    }
  }
  console.log(`PASS ${path} returned ${response.status}`);
}

await check("/", [200], "LIFE OS", { "x-frame-options": "DENY", "x-content-type-options": "nosniff", "cross-origin-opener-policy": "same-origin" });
await check("/login", [200, 307, 308], null);
await check("/privacy", [200], "Your planner is personal");
await check("/terms", [200], "Clear expectations");
await check("/support", [200], "Help without another maze");
await check("/app", [200, 307, 308], null);
await check("/access", [307, 308], null);
await check("/admin/access", [307, 308], null);
await check("/api/account/export", [401], '"error":"Authentication required."', { "cache-control": "no-store", "x-content-type-options": "nosniff" });
await check("/api/capture", [401], '"error":"invalid_token"', {
  "cache-control": "no-store", "www-authenticate": 'Bearer realm="life-os-capture"', "x-content-type-options": "nosniff",
}, "POST");
const apiHeaders = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
await check("/.well-known/apple-app-site-association", [200], '"applinks"', {
  "content-type": /^application\/json/i, "x-content-type-options": "nosniff",
});
await check("/api/account/delete", [405], null, { ...apiHeaders, allow: "POST" });
await check("/api/account/delete", [401], null, apiHeaders, "POST", { confirm: "DELETE MY LIFE OS DATA", platform: "ios" });
await check("/api/mcp", [405], null, { ...apiHeaders, allow: "POST" });
await check("/api/mcp", [401], '"error":"invalid_token"', {
  ...apiHeaders, "www-authenticate": 'Bearer realm="life-os-mcp"',
}, "POST");
for (const endpoint of ["today", "schedule", "gtd", "reflection"]) {
  for (const method of endpoint === "today" ? ["GET"] : ["GET", "POST"]) {
    await check(`/api/ai/${endpoint}`, [401], '"error":"invalid_token"', {
      ...apiHeaders, "www-authenticate": 'Bearer realm="life-os-ai"',
    }, method);
  }
}
await check("/api/health", [200], '"status":"ok"');
console.log("Runtime smoke verification complete.");
