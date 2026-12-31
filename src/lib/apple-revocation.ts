import { sign } from "node:crypto";

type Platform = "ios" | "web";
type Environment = Record<string, string | undefined>;
const issuer = "https://appleid.apple.com";
export const defaultAppleBundleId = "com.ahmedkhalaf.mylifeos";

function appleConfig(platform: Platform, env: Environment) {
  const teamId = env.APPLE_TEAM_ID?.trim();
  const keyId = env.APPLE_KEY_ID?.trim();
  const privateKeyPem = env.APPLE_PRIVATE_KEY?.trim().replace(/\\n/g, "\n");
  const clientId = platform === "ios"
    ? env.APPLE_BUNDLE_ID?.trim() || defaultAppleBundleId
    : env.APPLE_SERVICES_ID?.trim();
  return teamId && keyId && privateKeyPem && clientId ? { teamId, keyId, privateKeyPem, clientId } : null;
}

export function isAppleRevocationConfigured(platform: Platform, env: Environment = process.env) {
  return appleConfig(platform, env) !== null;
}

export function createAppleClientSecret({ teamId, keyId, clientId, privateKeyPem, nowSeconds }: {
  teamId: string;
  keyId: string;
  clientId: string;
  privateKeyPem: string;
  nowSeconds: number;
}) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "ES256", kid: keyId, typ: "JWT" });
  const payload = encode({ iss: teamId, iat: nowSeconds, exp: nowSeconds + 300, aud: issuer, sub: clientId });
  const input = header + "." + payload;
  const signature = sign("sha256", Buffer.from(input), { key: privateKeyPem, dsaEncoding: "ieee-p1363" });
  return input + "." + signature.toString("base64url");
}

export async function revokeAppleAuthorizationCode({
  authorizationCode, platform, env = process.env, fetchImpl = fetch,
}: {
  authorizationCode: string;
  platform: Platform;
  env?: Environment;
  fetchImpl?: typeof fetch;
}): Promise<boolean> {
  const config = appleConfig(platform, env);
  if (!config) return false;
  try {
    const clientSecret = createAppleClientSecret({ ...config, nowSeconds: Math.floor(Date.now() / 1000) });
    const post = (endpoint: "token" | "revoke", params: Record<string, string>) =>
      fetchImpl(issuer + "/auth/" + endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: config.clientId, client_secret: clientSecret, ...params }),
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
    const response = await post("token", { grant_type: "authorization_code", code: authorizationCode });
    if (!response.ok) return false;
    const tokens = await response.json();
    const hint = typeof tokens.refresh_token === "string" && tokens.refresh_token ? "refresh_token" : "access_token";
    const token = tokens[hint];
    if (typeof token !== "string" || !token) return false;
    return (await post("revoke", { token, token_type_hint: hint })).ok;
  } catch {
    // Neither provider responses nor exception details should leave this boundary.
    return false;
  }
}
