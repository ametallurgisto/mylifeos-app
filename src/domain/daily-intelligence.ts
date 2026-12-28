import type { FocusPresetKey } from "./focus-session.ts";
import type { AppView, NavIconName } from "./navigation.ts";
import type { EnergyLevel, PlannerSnapshot, Priority, RoutineOutcome } from "./planner.ts";

export type DayEnergyMode = "low" | "steady" | "peak";
export type LivingSignal = {
  id: string;
  label: string;
  value: string;
  detail: string;
  icon: NavIconName;
  view: AppView;
  tone: "teal" | "brand" | "amber" | "neutral";
};
export type EnergyAdaptation = {
  inferredMode: DayEnergyMode;
  activeMode: DayEnergyMode;
  inferenceReason: string;
  headline: string;
  recommendedPreset: FocusPresetKey;
  recommendedTask: Priority | null;
  orderedPriorities: Priority[];
  targetCapacityMinutes: number;
  routineHint: string;
};
export type FreshStartPlan = {
  remainingMinutes: number;
  keepIds: string[];
  moveIds: string[];
  keptMinutes: number;
  movedMinutes: number;
};
export type ShutdownSummary = {
  completedCount: number;
  openCount: number;
  focusedMinutesToday: number;
  routinesHonoredToday: number;
  routinesTotal: number;
  suggestedWin: string;
};

function latestMeasurement(snapshot: PlannerSnapshot, name: RegExp) {
  let latest = -Infinity;
  let value: number | null = null;
  for (const metric of snapshot.health.metrics) {
    if (!name.test(metric.name.trim())) continue;
    for (const entry of metric.entries) {
      const time = Date.parse(entry.measuredAt);
      if (time > latest && entry.numericValue !== null && Number.isFinite(entry.numericValue)) {
        latest = time;
        value = entry.numericValue;
      }
    }
  }
  return value;
}

function readEnergy(snapshot: PlannerSnapshot) {
  const sleep = latestMeasurement(snapshot, /^(?:sleep(?: duration| hours)?|hours of sleep)$/i);
  const morning = latestMeasurement(snapshot, /^(?:morning )?energy(?: level)?$/i);
  const { todayEntry, recentEntries, today } = snapshot.reflection;
  const energy = morning ?? todayEntry?.energyRating ?? recentEntries
    .filter((entry) => entry.date <= today && entry.energyRating !== null)
    .sort((a, b) => b.date.localeCompare(a.date))[0]?.energyRating ?? null;
  const readings = [];
  if (sleep !== null) readings.push(`${sleep}h sleep`);
  if (energy !== null) readings.push(`${energy}/5 ${morning !== null ? "morning" : "reflection"} energy`);
  return { sleep, energy, readings };
}

export function inferDayEnergyMode(snapshot: PlannerSnapshot): { mode: DayEnergyMode; reason: string } {
  const { sleep, energy, readings } = readEnergy(snapshot);
  let mode: DayEnergyMode = "steady";
  if ((sleep !== null && sleep < 6) || (energy !== null && energy <= 2)) {
    mode = "low";
  } else if (energy !== null && (energy >= 4.5 || (sleep !== null && sleep >= 7.5 && energy >= 4))) {
    mode = "peak";
  }
  return { mode, reason: readings.length ? `Based on ${readings.join(" & ")}` : "Steady baseline — adjust anytime" };
}

const modes = {
  low: {
    energy: "Low", preset: "just_start", headline: "Start with one small step.",
    routineHint: "Minimum versions count fully today.",
  },
  steady: {
    energy: "Medium", preset: "classic", headline: "Take one priority at a time.",
    routineHint: "Choose a routine that fits your day.",
  },
  peak: {
    energy: "High", preset: "deep", headline: "Make room for deep focus.",
    routineHint: "Leave a little time for your routines.",
  },
} as const;

const energyRank: Record<EnergyLevel, number> = { Low: 0, Medium: 1, High: 2 };

function compareEffort(a: Priority, b: Priority) {
  return energyRank[a.energy] - energyRank[b.energy] || a.estimateMinutes - b.estimateMinutes;
}

export function buildEnergyAdaptation(
  snapshot: PlannerSnapshot, priorities: readonly Priority[], selectedMode: DayEnergyMode | null,
): EnergyAdaptation {
  const { mode: inferredMode, reason } = inferDayEnergyMode(snapshot);
  const activeMode = selectedMode ?? inferredMode;
  const { energy, preset, headline, routineHint } = modes[activeMode];
  const matched: Priority[] = [];
  const remaining: Priority[] = [];
  const completed: Priority[] = [];
  for (const priority of priorities) {
    if (priority.completed) completed.push(priority);
    else if (priority.energy === energy) matched.push(priority);
    else remaining.push(priority);
  }
  return {
    inferredMode, activeMode, inferenceReason: reason, headline, routineHint,
    recommendedPreset: preset,
    recommendedTask: matched[0] ?? remaining.reduce<Priority | null>((best, task) =>
      !best || compareEffort(task, best) < 0 ? task : best, null),
    orderedPriorities: [...matched, ...remaining, ...completed],
    targetCapacityMinutes: activeMode === "low" ? Math.round(snapshot.availableMinutes * 0.65) : snapshot.availableMinutes,
  };
}

function routineCounts({ today, routines }: PlannerSnapshot["routines"], overrides?: Readonly<Record<string, RoutineOutcome>>) {
  const honored = routines.filter((routine) => {
    const outcome = overrides?.[`${routine.id}:${today}`] ?? routine.logs.find((log) => log.date === today)?.outcome;
    return outcome === "complete" || outcome === "minimum";
  });
  return { routinesHonoredToday: honored.length, routinesTotal: routines.length };
}

export function buildLivingSignals(
  snapshot: PlannerSnapshot, routineOverrides?: Readonly<Record<string, RoutineOutcome>>,
): LivingSignal[] {
  const { health, money, outcomes } = snapshot;
  const { readings } = readEnergy(snapshot);
  const { routinesHonoredToday, routinesTotal } = routineCounts(snapshot.routines, routineOverrides);
  return [
    {
      id: "health", label: "Health", icon: "health", view: "health", tone: "teal",
      value: readings[0] ?? `${health.movementMinutes} min`,
      detail: readings[1] ?? (readings.length ? "Latest check-in" : "Movement logged"),
    },
    {
      id: "routines", label: "Routines", icon: "routines", view: "routines", tone: "brand",
      value: `${routinesHonoredToday}/${routinesTotal}`, detail: "Honored today, including minimums",
    },
    {
      id: "money", label: "Money", icon: "money", view: "money", tone: "neutral",
      value: new Intl.NumberFormat("en", {
        style: "currency", currency: money.currency, maximumFractionDigits: money.safeToSpend % 1 ? 2 : 0,
      }).format(money.safeToSpend),
      detail: "Estimated after commitments",
    },
    {
      id: "outcomes", label: "Outcomes", icon: "outcomes", view: "outcomes", tone: "amber",
      value: `${outcomes.activeProjectCount} active project${outcomes.activeProjectCount === 1 ? "" : "s"}`,
      detail: `${outcomes.nextMilestoneCount} upcoming milestone${outcomes.nextMilestoneCount === 1 ? "" : "s"}`,
    },
  ];
}

export function buildFreshStartPlan(priorities: readonly Priority[], remainingMinutes: number): FreshStartPlan {
  const open = priorities.filter((task) => !task.completed).sort(compareEffort);
  const plan: FreshStartPlan = {
    remainingMinutes: Math.max(0, remainingMinutes), keepIds: [], moveIds: [], keptMinutes: 0, movedMinutes: 0,
  };
  // If nothing fits, retain one concrete next step and show its full estimate.
  const smallest = open.reduce<Priority | undefined>((best, task) =>
    !best || task.estimateMinutes < best.estimateMinutes ? task : best, undefined);
  for (const task of open) {
    if (plan.keptMinutes + task.estimateMinutes <= plan.remainingMinutes || (task === smallest && !plan.keepIds.length)) {
      plan.keepIds.push(task.id);
      plan.keptMinutes += task.estimateMinutes;
    } else {
      plan.moveIds.push(task.id);
      plan.movedMinutes += task.estimateMinutes;
    }
  }
  return plan;
}

export function buildShutdownSummary(
  snapshot: PlannerSnapshot, priorities: readonly Priority[], routineOverrides?: Readonly<Record<string, RoutineOutcome>>,
): ShutdownSummary {
  const { today } = snapshot.reflection;
  const { recent, current } = snapshot.focus;
  const sessions = new Map(recent.map((session) => [session.id, session]));
  if (current) sessions.set(current.id, current);
  let seconds = 0;
  for (const session of sessions.values()) {
    if (session.startedAt.slice(0, 10) === today || session.completedAt?.slice(0, 10) === today) {
      seconds += session.focusedSeconds;
    }
  }
  const focusedMinutesToday = Math.round(seconds / 60);
  const { routinesHonoredToday, routinesTotal } = routineCounts(snapshot.routines, routineOverrides);
  const completedCount = priorities.filter((task) => task.completed).length;
  let suggestedWin = "I took a moment to close my day.";
  if (completedCount) suggestedWin = `I finished ${completedCount} ${completedCount === 1 ? "priority" : "priorities"} today.`;
  else if (focusedMinutesToday) suggestedWin = `I made time for ${focusedMinutesToday} min of focus today.`;
  else if (routinesHonoredToday) suggestedWin = "I made time for my routines today.";
  return {
    completedCount, openCount: priorities.length - completedCount, focusedMinutesToday,
    routinesHonoredToday, routinesTotal, suggestedWin,
  };
}
