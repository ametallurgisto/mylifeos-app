import "server-only";

export function isPublicRegistrationEnabled() {
  return process.env.REGISTRATION_MODE === "public";
}
