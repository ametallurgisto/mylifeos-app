import { getAnchorForView } from "./navigation.ts";
import type { AppView, NavIconName, PrimaryAnchor } from "./navigation.ts";
import type { PlannerSnapshot, RoutineOutcome } from "./planner.ts";

export type AttentionUrgency = "now" | "soon" | "gentle";
export type AttentionCategory =
  | "task_overdue" | "task_due" | "inbox" | "routine" | "milestone"
  | "gtd_waiting" | "gtd_project" | "subscription" | "budget" | "review";

export type TriageActionTone = "primary" | "subtle" | "calm" | "danger";
export type TriageAction = { id: string; label: string; tone: TriageActionTone } & (
  | { kind: "complete_priority"; taskId: string; title: string }
  | { kind: "reschedule_task"; taskId: string; targetDate: string | null }
  | { kind: "start_focus"; taskId: string }
  | { kind: "promote_inbox"; inboxId: string; body: string }
  | { kind: "dismiss_inbox"; inboxId: string }
  | { kind: "log_routine"; routineId: string; outcome: RoutineOutcome }
  | { kind: "complete_milestone"; milestoneId: string; title: string }
  | { kind: "snooze"; itemId: string }
  | { kind: "navigate"; view: AppView }
);

export type AttentionItem = {
  id: string;
  category: AttentionCategory;
  icon: NavIconName;
  urgency: AttentionUrgency;
  urgencyLabel: string;
  title: string;
  detail: string;
  view: AppView;
  anchor: PrimaryAnchor;
  actions: TriageAction[];
};

export type AttentionSummary = {
  total: number;
  nowCount: number;
  soonCount: number;
  gentleCount: number;
  topUrgency: AttentionUrgency | "clear";
  pillLabel: string;
  byView: Partial<Record<AppView, number>>;
  byAnchor: Record<PrimaryAnchor, number>;
};

export type BuildAttentionOptions = {
  snoozedIds?: ReadonlySet<string>;
  milestoneOverrides?: Readonly<Record<string, boolean>>;
  routineOverrides?: Readonly<Record<string, RoutineOutcome>>;
};

const urgencyLabels = { now: "Needs attention", soon: "Coming up", gentle: "Gentle reminder" };
const urgencyOrder = { now: 0, soon: 1, gentle: 2 };

function utcNoon(date: string) {
  return new Date(`${date}T12:00:00Z`);
}

export function getTomorrowDate(snapshot: PlannerSnapshot): string | null {
  const { today } = snapshot.reflection;
  const { days } = snapshot.week;
  const index = days.findIndex((day) => day.date === today);
  if (index >= 0 && days[index + 1]) return days[index + 1].date;

  const date = utcNoon(today);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function upcoming(today: Date, target: string | null) {
  if (!target) return null;
  const days = (utcNoon(target).getTime() - today.getTime()) / 86_400_000;
  if (!Number.isFinite(days) || days < 0 || days > 7) return null;
  const urgency: AttentionUrgency = days <= 2 ? "now" : "soon";
  const when = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
  return { urgency, when };
}

function navigate(view: AppView, label: string, tone: TriageActionTone = "primary"): TriageAction {
  return { id: `open-${view}`, kind: "navigate", label, tone, view };
}

function snooze(itemId: string, label = "Later today"): TriageAction {
  return { id: "snooze", kind: "snooze", label, tone: "calm", itemId };
}

type Candidate = Omit<AttentionItem, "anchor" | "urgencyLabel">;

function taskItems(snapshot: PlannerSnapshot): Candidate[] {
  const { today } = snapshot.reflection;
  const tomorrow = getTomorrowDate(snapshot);
  const { priorities, prioritization, week } = snapshot;
  const knownTasks = new Map(
    [...week.backlog, ...week.days.flatMap((day) => day.tasks), ...priorities].map((task) => [task.id, task]),
  );
  const dueDates = new Map(prioritization.tasks.map((task) => [task.id, task.dueAt?.slice(0, 10)]));
  const items: Candidate[] = [];

  function actions(taskId: string, title: string): TriageAction[] {
    const result: TriageAction[] = [];
    if (knownTasks.has(taskId)) {
      result.push({ id: "done", kind: "complete_priority", label: "Done", tone: "primary", taskId, title });
    }
    result.push(
      { id: "tomorrow", kind: "reschedule_task", label: "Tomorrow", tone: "subtle", taskId, targetDate: tomorrow },
      { id: "focus", kind: "start_focus", label: "Focus", tone: "subtle", taskId },
    );
    return result;
  }

  for (const task of prioritization.tasks) {
    const due = dueDates.get(task.id);
    if (!due || due >= today || knownTasks.get(task.id)?.completed) continue;
    const id = `overdue:${task.id}`;
    items.push({
      id, category: "task_overdue", icon: "attention", view: "week", urgency: "now",
      title: task.title, detail: `Due ${due}. Choose a next step when you’re ready.`,
      actions: [...actions(task.id, task.title), snooze(id, "Later")],
    });
  }

  // Check before snoozing so a hidden task never resurfaces as a summary.
  if (!items.length && snapshot.overdueCount > 0) {
    const count = snapshot.overdueCount;
    items.push({
      id: "overdue-summary", category: "task_overdue", icon: "attention", view: "week", urgency: "now",
      title: `${count} overdue ${count === 1 ? "task" : "tasks"}`,
      detail: "Choose what still fits this week.",
      actions: [navigate("week", "Review week"), snooze("overdue-summary")],
    });
  }

  // Prefer explicit dates. Fill gaps in the count only from priorities with no known due date.
  const open = priorities.filter((task) => !task.completed);
  const dueToday = open.filter((task) => dueDates.get(task.id) === today);
  const remaining = Math.max(0, Math.min(3, snapshot.dueTodayCount) - dueToday.length);
  const fallback = open.filter((task) => !dueDates.get(task.id)).slice(0, remaining);
  for (const task of [...dueToday, ...fallback]) {
    items.push({
      id: `due:${task.id}`, category: "task_due", icon: "today", view: "today", urgency: "now",
      title: task.title, detail: task.nextAction || "Choose a next step for today.",
      actions: actions(task.id, task.title),
    });
  }
  return items;
}

export function buildAttentionItems(snapshot: PlannerSnapshot, options: BuildAttentionOptions = {}): AttentionItem[] {
  const { inboxItems, routines, outcomes, gtd, reflection, review, money } = snapshot;
  const today = utcNoon(reflection.today);
  const items = taskItems(snapshot);

  const captures = inboxItems.filter((item) => !options.snoozedIds?.has(`inbox:${item.id}`));
  for (const { id: inboxId, body } of captures.slice(0, 3)) {
    items.push({
      id: `inbox:${inboxId}`, category: "inbox", icon: "inbox", view: "inbox",
      urgency: inboxItems.length >= 10 ? "soon" : "gentle",
      title: body, detail: "Choose where this capture belongs.",
      actions: [
        { id: "promote", kind: "promote_inbox", label: "Add to Today", tone: "primary", inboxId, body },
        { id: "dismiss", kind: "dismiss_inbox", label: "Let it go", tone: "calm", inboxId },
        navigate("gtd", "Clarify", "subtle"),
      ],
    });
  }
  if (captures.length > 3) {
    const count = captures.length - 3;
    items.push({
      id: "inbox-overflow", category: "inbox", icon: "inbox", view: "inbox", urgency: "gentle",
      title: `${count} more ${count === 1 ? "capture" : "captures"} in Inbox`,
      detail: "Return to these when you have room.",
      actions: [navigate("inbox", "Open Inbox")],
    });
  }

  for (const routine of routines.routines) {
    const routineId = routine.id;
    if (options.routineOverrides?.[`${routineId}:${routines.today}`] ||
        routine.logs.some((log) => log.date === routines.today)) continue;
    items.push({
      id: `routine:${routineId}`, category: "routine", icon: "routines", view: "routines", urgency: "gentle",
      title: routine.title, detail: `Minimum: ${routine.minimumVersion}`,
      actions: [
        { id: "full", kind: "log_routine", label: "Full", tone: "primary", routineId, outcome: "complete" },
        { id: "minimum", kind: "log_routine", label: "Minimum", tone: "subtle", routineId, outcome: "minimum" },
        { id: "rest", kind: "log_routine", label: "Rest", tone: "calm", routineId, outcome: "intentional_skip" },
      ],
    });
  }

  const milestones = outcomes.goals.flatMap((goal) => goal.projects).flatMap((project) => project.milestones);
  for (const { id: milestoneId, title, completed, targetDate } of milestones) {
    if (options.milestoneOverrides?.[milestoneId] ?? completed) continue;
    const due = upcoming(today, targetDate);
    if (!due) continue;
    items.push({
      id: `milestone:${milestoneId}`, category: "milestone", icon: "outcomes", view: "outcomes",
      urgency: due.urgency, title, detail: `Milestone due ${due.when}.`,
      actions: [
        { id: "done", kind: "complete_milestone", label: "Mark done", tone: "primary", milestoneId, title },
        navigate("outcomes", "Outcomes", "subtle"),
      ],
    });
  }

  for (const task of gtd.waitingFor) {
    if (!task.followUpOn || task.followUpOn > reflection.today) continue;
    const id = `gtd-waiting:${task.id}`;
    items.push({
      id, category: "gtd_waiting", icon: "gtd", view: "gtd", urgency: "gentle",
      title: task.title, detail: task.delegatedTo ? `Follow up with ${task.delegatedTo}.` : "Ready for a follow-up.",
      actions: [navigate("gtd", "Open GTD"), snooze(id)],
    });
  }
  for (const project of gtd.projects) {
    if (!project.needsNextAction) continue;
    const id = `gtd-project:${project.id}`;
    items.push({
      id, category: "gtd_project", icon: "gtd", view: "gtd", urgency: "gentle",
      title: project.title, detail: "Choose a next action for this project.",
      actions: [navigate("gtd", "Open GTD"), snooze(id)],
    });
  }

  if (today.getUTCDay() === 0 && !review.completed) {
    items.push({
      id: "weekly-review", category: "review", icon: "review", view: "review", urgency: "soon",
      title: "Your weekly review is ready", detail: "Look back on this week and choose an intention for the next.",
      actions: [navigate("review", "Start review"), snooze("weekly-review")],
    });
  }

  for (const subscription of money.subscriptions) {
    const renewal = upcoming(today, subscription.nextRenewalOn);
    if (!renewal) continue;
    const id = `subscription:${subscription.id}`;
    items.push({
      id, category: "subscription", icon: "money", view: "money", urgency: renewal.urgency,
      title: `${subscription.name} renews ${renewal.when}`,
      detail: `${subscription.amount} ${subscription.currency} · ${subscription.cadence}`,
      actions: [navigate("money", "Review money"), snooze(id, "Acknowledge")],
    });
  }
  if (money.safeToSpend < 0) {
    items.push({
      id: "budget", category: "budget", icon: "money", view: "money", urgency: "now",
      title: "Your planned spending is over capacity",
      detail: `Review the difference of ${Math.abs(money.safeToSpend)} ${money.currency}.`,
      actions: [navigate("money", "Review money"), snooze("budget", "Acknowledge")],
    });
  }

  // Give urgent items first choice of both category slots and the overall limit.
  const visible: AttentionItem[] = [];
  const counts = { task_overdue: 0, routine: 0, milestone: 0 };
  items.sort((a, b) => urgencyOrder[a.urgency] - urgencyOrder[b.urgency]);
  for (const item of items) {
    if (options.snoozedIds?.has(item.id)) continue;
    const { category } = item;
    if (category === "task_overdue" || category === "routine" || category === "milestone") {
      if (counts[category] >= 3) continue;
      counts[category]++;
    }
    visible.push({
      ...item,
      anchor: getAnchorForView(item.view),
      urgencyLabel: urgencyLabels[item.urgency],
      actions: item.actions.map((action) => ({ ...action, id: `${item.id}:${action.id}` })),
    });
    if (visible.length === 14) break;
  }
  return visible;
}

export function summarizeAttention(items: readonly AttentionItem[]): AttentionSummary {
  const byAnchor = { today: 0, plan: 0, focus: 0, reflect: 0, life: 0 };
  const byView: AttentionSummary["byView"] = {};
  const counts = { now: 0, soon: 0, gentle: 0 };
  for (const item of items) {
    counts[item.urgency]++;
    byAnchor[item.anchor]++;
    byView[item.view] = (byView[item.view] ?? 0) + 1;
  }
  const total = items.length;
  const { now: nowCount, soon: soonCount, gentle: gentleCount } = counts;
  return {
    total, nowCount, soonCount, gentleCount, byView, byAnchor,
    topUrgency: nowCount ? "now" : soonCount ? "soon" : gentleCount ? "gentle" : "clear",
    pillLabel: nowCount
      ? `${nowCount} need${nowCount === 1 ? "s" : ""} attention`
      : total ? `${total} waiting` : "All clear",
  };
}
