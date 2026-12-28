export type FocusPresetKey = "just_start" | "classic" | "deep" | "custom";
export type FocusSessionStatus = "running" | "paused" | "completed" | "interrupted";
export type FocusEndReason = "timer_elapsed" | "finished_early" | "interrupted";

export const FOCUS_PRESETS = [
  { key: "just_start", label: "Just start", minutes: 5, seconds: 300 },
  { key: "classic", label: "Classic focus", minutes: 25, seconds: 1500 },
  { key: "deep", label: "Deep focus", minutes: 50, seconds: 3000 },
] as const;

export type FocusSession = {
  id: string;
  taskId: string | null;
  taskTitle: string;
  label: string;
  plannedSeconds: number;
  remainingSeconds: number;
  focusedSeconds: number;
  status: FocusSessionStatus;
  endReason: FocusEndReason | null;
  version: number;
  startedAt: string;
  endsAt: string | null;
  pausedAt: string | null;
  completedAt: string | null;
  lastResumedAt: string | null;
  interruptionCount: number;
};

export type FocusSnapshot = { current: FocusSession | null; recent: FocusSession[] };
export type StartFocusInput = { taskId: string; preset: FocusPresetKey; customMinutes: number | null };
export type FocusMutationInput = { sessionId: string; expectedVersion: number };
export type FocusEvent = { type: "pause" | "resume" | "finish" | "stop" | "reconcile" };

export function resolveFocusDuration(preset: FocusPresetKey, customMinutes?: number | null) {
  if (preset === "custom") {
    if (!Number.isInteger(customMinutes) || customMinutes === null || customMinutes === undefined || customMinutes < 1 || customMinutes > 180) {
      throw new Error("Custom focus time must be between 1 and 180 minutes.");
    }
    return customMinutes * 60;
  }
  const locked = FOCUS_PRESETS.find((item) => item.key === preset);
  if (!locked) throw new Error("Unknown focus preset.");
  return locked.seconds;
}

export function focusPresetLabel(preset: FocusPresetKey, customMinutes?: number | null) {
  if (preset === "custom") return `Custom focus · ${customMinutes} min`;
  return FOCUS_PRESETS.find((item) => item.key === preset)?.label ?? "Focus session";
}

export function focusRemainingSeconds(session: FocusSession, now = new Date()) {
  if (session.status === "completed" || session.status === "interrupted") return 0;
  if (session.status === "paused" || !session.endsAt) return Math.max(0, session.remainingSeconds);
  return Math.max(0, Math.ceil((new Date(session.endsAt).getTime() - now.getTime()) / 1000));
}

export function transitionFocusSession(session: FocusSession, event: FocusEvent, now = new Date()): FocusSession {
  const nowIso = now.toISOString();
  const remaining = focusRemainingSeconds(session, now);
  const elapsed = session.status === "running" && session.lastResumedAt
    ? Math.max(0, Math.min(session.remainingSeconds, Math.floor((now.getTime() - new Date(session.lastResumedAt).getTime()) / 1000)))
    : 0;
  const focusedSeconds = Math.min(session.plannedSeconds, session.focusedSeconds + elapsed);
  if (session.status === "completed" || session.status === "interrupted") return session;
  if (event.type === "reconcile") return session.status === "running" && remaining === 0
    ? { ...session, status: "completed", endReason: "timer_elapsed", focusedSeconds: session.plannedSeconds, remainingSeconds: 0, endsAt: null, lastResumedAt: null, completedAt: nowIso, version: session.version + 1 }
    : session;
  if (event.type === "finish") return { ...session, status: "completed", endReason: remaining === 0 ? "timer_elapsed" : "finished_early", focusedSeconds, remainingSeconds: remaining, endsAt: null, pausedAt: null, lastResumedAt: null, completedAt: nowIso, version: session.version + 1 };
  if (event.type === "stop") return { ...session, status: "interrupted", endReason: "interrupted", focusedSeconds, remainingSeconds: remaining, endsAt: null, pausedAt: null, lastResumedAt: null, completedAt: nowIso, interruptionCount: session.interruptionCount + 1, version: session.version + 1 };
  if (event.type === "pause") {
    if (session.status !== "running") return session;
    if (remaining === 0) return { ...session, status: "completed", endReason: "timer_elapsed", focusedSeconds: session.plannedSeconds, remainingSeconds: 0, endsAt: null, lastResumedAt: null, completedAt: nowIso, version: session.version + 1 };
    return { ...session, status: "paused", focusedSeconds, remainingSeconds: remaining, endsAt: null, pausedAt: nowIso, lastResumedAt: null, version: session.version + 1 };
  }
  if (session.status !== "paused") return session;
  return { ...session, status: "running", endsAt: new Date(now.getTime() + session.remainingSeconds * 1000).toISOString(), pausedAt: null, lastResumedAt: nowIso, version: session.version + 1 };
}
