export const AI_SCOPES = [
  "inbox:write", "plan:read", "gtd:read", "gtd:write", "schedule:write", "reflect:read", "reflect:write",
] as const;

export type AiScope = (typeof AI_SCOPES)[number];

export function isAiScope(value: unknown): value is AiScope {
  return typeof value === "string" && AI_SCOPES.some((scope) => scope === value);
}

export function validAiScopes(value: unknown): value is AiScope[] {
  return Array.isArray(value) && value.length >= 1 && value.length <= AI_SCOPES.length &&
    new Set(value).size === value.length && Array.from(value).every(isAiScope);
}

export const AI_TOKEN_PATTERN = /^los_ai_[A-Za-z0-9_-]{43}$/;
export const AI_BEARER_PATTERN = /^Bearer (los_(?:cap|ai)_[A-Za-z0-9_-]{43})$/;
export const TOKEN_PREFIX_LENGTH = 16;
