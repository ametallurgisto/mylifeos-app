import "server-only";

export function isPublicRegistrationEnabled() {
  return process.env.REGISTRATION_MODE === "public";
}

export function isAppleAuthEnabled() {
  return process.env.NEXT_PUBLIC_APPLE_AUTH_ENABLED === "true";
}
