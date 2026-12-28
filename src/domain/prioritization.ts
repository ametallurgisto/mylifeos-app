export type EisenhowerBucket = "do_first" | "schedule" | "delegate_reduce" | "release_backlog" | "needs_clarity";
export type EffortImpactBucket = "quick_win" | "major_project" | "fill_in" | "consider_releasing" | "consider" | "needs_clarity";

export type PrioritizationTask = {
  id: string;
  title: string;
  nextAction: string;
  estimateMinutes: number;
  energy: "Low" | "Medium" | "High";
  scheduledFor: string | null;
  dueAt: string | null;
  createdAt: string;
  urgent: boolean | null;
  important: boolean | null;
  impact: number | null;
  effort: number | null;
};

export type PrioritizedTask = PrioritizationTask & {
  eisenhowerBucket: EisenhowerBucket;
  effortImpactBucket: EffortImpactBucket;
  reason: string;
};

export type PrioritizationSnapshot = {
  tasks: PrioritizedTask[];
  recommended: PrioritizedTask[];
  needsClarity: PrioritizedTask[];
};

export type SaveTaskDecisionInput = {
  taskId: string;
  urgent: boolean | null;
  important: boolean | null;
  impact: number | null;
  effort: number | null;
};

export function classifyEisenhower(urgent: boolean | null, important: boolean | null): EisenhowerBucket {
  if (urgent === null || important === null) return "needs_clarity";
  if (urgent && important) return "do_first";
  if (important) return "schedule";
  if (urgent) return "delegate_reduce";
  return "release_backlog";
}

export function classifyEffortImpact(impact: number | null, effort: number | null): EffortImpactBucket {
  if (impact === null || effort === null) return "needs_clarity";
  if (impact >= 7 && effort <= 4) return "quick_win";
  if (impact >= 7 && effort >= 7) return "major_project";
  if (impact <= 4 && effort <= 4) return "fill_in";
  if (impact <= 4 && effort >= 7) return "consider_releasing";
  return "consider";
}

function recommendationReason(task: PrioritizedTask) {
  if (task.eisenhowerBucket === "do_first" && task.effortImpactBucket === "quick_win") {
    return "Urgent, important, and high impact with relatively low effort.";
  }
  if (task.eisenhowerBucket === "do_first") return "Both urgent and important, so it deserves timely attention.";
  if (task.effortImpactBucket === "quick_win") return "High impact with relatively low effort.";
  if (task.eisenhowerBucket === "schedule") return "Important but not urgent, so protecting time for it can help.";
  if (task.effortImpactBucket === "major_project") return "High impact and higher effort; a clear first step can make it easier to begin.";
  if (task.effortImpactBucket === "consider") return "Its impact and effort sit in the middle; use your context to decide.";
  if (task.eisenhowerBucket === "delegate_reduce") return "Urgent but less important; reducing or sharing it may protect your attention.";
  if (task.effortImpactBucket === "fill_in") return "Lower impact and lower effort; useful when you have a small pocket of time.";
  return "Lower impact and higher effort; consider postponing, reducing, or releasing it.";
}

const EISENHOWER_TIER: Record<EisenhowerBucket, number> = {
  do_first: 0,
  schedule: 1,
  delegate_reduce: 2,
  release_backlog: 3,
  needs_clarity: 4,
};

const EFFORT_IMPACT_TIER: Record<EffortImpactBucket, number> = {
  quick_win: 0,
  major_project: 1,
  consider: 2,
  fill_in: 3,
  consider_releasing: 4,
  needs_clarity: 5,
};

function compareNullableDate(left: string | null, right: string | null) {
  if (left === right) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left.localeCompare(right);
}

export function compareRecommendations(left: PrioritizedTask, right: PrioritizedTask) {
  const eisenhowerTier = EISENHOWER_TIER[left.eisenhowerBucket] - EISENHOWER_TIER[right.eisenhowerBucket];
  if (eisenhowerTier) return eisenhowerTier;
  const effortImpactTier = EFFORT_IMPACT_TIER[left.effortImpactBucket] - EFFORT_IMPACT_TIER[right.effortImpactBucket];
  if (effortImpactTier) return effortImpactTier;
  const impact = (right.impact ?? 0) - (left.impact ?? 0);
  if (impact) return impact;
  const effort = (left.effort ?? 11) - (right.effort ?? 11);
  if (effort) return effort;
  const dueAt = compareNullableDate(left.dueAt, right.dueAt);
  if (dueAt) return dueAt;
  const createdAt = left.createdAt.localeCompare(right.createdAt);
  if (createdAt) return createdAt;
  const title = left.title.localeCompare(right.title);
  return title || left.id.localeCompare(right.id);
}

export function buildPrioritizationSnapshot(tasks: PrioritizationTask[]): PrioritizationSnapshot {
  const enriched = tasks.map((task) => {
    const enrichedTask: PrioritizedTask = {
      ...task,
      eisenhowerBucket: classifyEisenhower(task.urgent, task.important),
      effortImpactBucket: classifyEffortImpact(task.impact, task.effort),
      reason: "",
    };
    return { ...enrichedTask, reason: recommendationReason(enrichedTask) };
  });
  const needsClarity = enriched.filter((task) => task.eisenhowerBucket === "needs_clarity" || task.effortImpactBucket === "needs_clarity");
  const recommended = enriched
    .filter((task) => !needsClarity.includes(task))
    .sort(compareRecommendations)
    .slice(0, 3);
  return { tasks: enriched, recommended, needsClarity };
}

export function selectNeedsClarityEditor(snapshot: PrioritizationSnapshot) {
  return snapshot.needsClarity[0] ?? null;
}

export function selectEisenhowerBoardTasks(snapshot: PrioritizationSnapshot) {
  return snapshot.tasks.filter((task) => task.eisenhowerBucket !== "needs_clarity");
}

export function selectFullyResolvedTasks(snapshot: PrioritizationSnapshot) {
  return snapshot.tasks.filter((task) => task.eisenhowerBucket !== "needs_clarity" && task.effortImpactBucket !== "needs_clarity");
}
