import "server-only";

export function isCaptchaRequired() {
  return process.env.CAPTCHA_REQUIRED === "true";
}

export function getTurnstileSiteKey() {
  return process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";
}
