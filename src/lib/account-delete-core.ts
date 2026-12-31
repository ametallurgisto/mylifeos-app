import { isAppleRevocationConfigured, revokeAppleAuthorizationCode } from "./apple-revocation.ts";

type DeletionRequest = {
  supabase: { rpc(name: "delete_own_account"): PromiseLike<{ data: unknown; error: unknown }> };
  user: { identities?: { provider: string }[]; app_metadata?: { providers?: string[] } };
  platform: "ios" | "web";
  requireAppleRevocation?: boolean;
  appleAuthorizationCode?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
};

export async function executeAccountDeletion({
  supabase, user, platform, requireAppleRevocation = platform === "ios", appleAuthorizationCode, env, fetchImpl,
}: DeletionRequest) {
  const hasApple = user.identities?.some((identity) => identity.provider === "apple")
    || user.app_metadata?.providers?.includes("apple");
  let appleTokenRevoked = false;
  if (appleAuthorizationCode) {
    if (!isAppleRevocationConfigured(platform, env)) {
      return { ok: false, status: 503, error: "apple_revocation_unconfigured" } as const;
    }
    appleTokenRevoked = await revokeAppleAuthorizationCode({
      authorizationCode: appleAuthorizationCode, platform, env, fetchImpl,
    });
    if (!appleTokenRevoked) return { ok: false, status: 502, error: "apple_revocation_failed" } as const;
  } else if (hasApple && requireAppleRevocation) {
    return { ok: false, status: 400, error: "apple_reauth_required" } as const;
  }

  try {
    const { data, error } = await supabase.rpc("delete_own_account");
    if (!error && data === true) return { ok: true, status: 200, deleted: true, appleTokenRevoked } as const;
  } catch {
    // Use the same public failure for transport errors and rejected RPCs.
  }
  return { ok: false, status: 500, error: "delete_failed" } as const;
}
