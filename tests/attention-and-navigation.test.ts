import assert from "node:assert/strict";
import test from "node:test";
import { buildAttentionItems, getTomorrowDate, summarizeAttention } from "../src/domain/attention.ts";
import type { AttentionItem } from "../src/domain/attention.ts";
import {
  getAnchorForView, getSubtabsForAnchor, isLifeHubView, isPlanSubView, isReflectSubView,
  LIFE_HUB_TABS, PLAN_SUBTABS, PRIMARY_ANCHORS, REFLECT_SUBTABS, resolveAnchorTargetView,
} from "../src/domain/navigation.ts";
import type { AppView, PrimaryAnchor } from "../src/domain/navigation.ts";
import type { PlannerSnapshot, Priority, Routine, WeekDay } from "../src/domain/planner.ts";

const today = "2026-12-28"; // Monday
const yesterday = "2026-12-27";
const tomorrow = "2026-12-29";

function day(date: string): WeekDay {
  return {
    date, weekday: "", dayNumber: date.slice(-2), month: "", isToday: date === today,
    tasks: [], plannedMinutes: 0, capacityMinutes: 300,
  };
}

function snapshot(): PlannerSnapshot {
  return {
    userName: "Test", guidedMode: false, reducedMotion: false, dateLabel: today,
    priorities: [], schedule: [], inboxItems: [], inboxCount: 0, dueTodayCount: 0, overdueCount: 0,
    scheduledMinutes: 0, timeBlockedTaskIds: [], availableMinutes: 300,
    week: { label: "", days: [day(yesterday), day(today), day(tomorrow)], backlog: [] },
    review: {
      weekStart: today, nextWeekStart: "2027-01-04", label: "", completedTasks: [], openTasks: [],
      inboxCount: 0, completed: false, intention: "",
    },
    outcomes: { goals: [], activeProjectCount: 0, openTaskCount: 0, nextMilestoneCount: 0 },
    routines: { today, days: [], routines: [], completedToday: 0, minimumToday: 0, intentionalSkipToday: 0 },
    learning: { items: [], activeCount: 0, savedCount: 0, completedCount: 0, noteCount: 0 },
    reflection: {
      today, todayEntry: null, recentEntries: [], reflectedDays: 0, averageMood: null, averageEnergy: null,
      winsCaptured: 0, historyLimitReached: false,
    },
    money: {
      monthLabel: "", currency: "EGP", income: 0, spent: 0, planned: 0, safeToSpend: 0,
      budgets: [], transactions: [], subscriptions: [], upcomingCommitments: 0,
    },
    health: { metrics: [], workouts: [], movementSessions: 0, movementMinutes: 0, signalsLogged: 0 },
    lifestyle: { shoppingItems: [], recipes: [], watchItems: [], openShoppingCount: 0, watchingCount: 0 },
    prioritization: { tasks: [], recommended: [], needsClarity: [] },
    focus: { current: null, recent: [] },
    timeBlocking: { today, timezone: "UTC", days: [], blocks: [], capacityMinutes: 300 },
    gtd: {
      inbox: [], nextActions: [], waitingFor: [], someday: [], projects: [], reference: [],
      counts: { tasks: 0, projects: 0, reference: 0 },
    },
  };
}

function priority(id: string, completed = false): Priority {
  return { id, title: id, nextAction: "First step", estimateMinutes: 15, energy: "Medium", completed };
}

function task(id: string, dueAt: string | null): PlannerSnapshot["prioritization"]["tasks"][number] {
  return {
    id, title: id, nextAction: "First step", estimateMinutes: 15, energy: "Medium", scheduledFor: null,
    dueAt, createdAt: yesterday, urgent: null, important: null, impact: null, effort: null,
    eisenhowerBucket: "needs_clarity", effortImpactBucket: "needs_clarity", reason: "",
  };
}

function captures(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: String(index), body: `Note ${index}`, kind: "capture", createdAt: today, version: 1,
  }));
}

function routine(id: string): Routine {
  return { id, title: id, minimumVersion: "One minute", cadenceLabel: "Daily", targetPerWeek: 7, logs: [] };
}

function addMilestones(data: PlannerSnapshot, ...dates: (string | null)[]) {
  const milestones = dates.map((targetDate, index) => ({
    id: String(index), title: `Step ${index}`, completed: false, targetDate,
  }));
  data.outcomes.goals.push({
    id: "goal", title: "Goal", currentValue: null, targetValue: null, unit: "", targetDate: null, progressPercent: 0,
    projects: [{
      id: "project", title: "Project", desiredOutcome: "", targetDate: null,
      openTaskCount: 0, completedTaskCount: 0, milestones,
    }],
  });
  return milestones;
}

function checkNavigation(item: AttentionItem, view: AppView, label: string, later = "Later today") {
  assert.equal(item.view, view);
  assert.equal(item.anchor, getAnchorForView(view));
  assert.deepEqual(item.actions.map((a) => a.label), [label, later]);
  const [open, snooze] = item.actions;
  assert.ok(open.kind === "navigate" && open.view === view);
  assert.ok(snooze.kind === "snooze" && snooze.itemId === item.id);
}

test("all 15 destinations belong to the correct anchor and only its matching subgroup", () => {
  const mapping: Record<AppView, PrimaryAnchor> = {
    today: "today", focus: "focus",
    inbox: "plan", gtd: "plan", prioritize: "plan", "time-blocks": "plan", week: "plan",
    reflection: "reflect", review: "reflect",
    outcomes: "life", routines: "life", learning: "life", money: "life", health: "life", lifestyle: "life",
  };
  assert.equal(Object.keys(mapping).length, 15);
  for (const view of Object.keys(mapping) as AppView[]) {
    assert.equal(getAnchorForView(view), mapping[view], view);
    assert.equal(isPlanSubView(view), mapping[view] === "plan", view);
    assert.equal(isReflectSubView(view), mapping[view] === "reflect", view);
    assert.equal(isLifeHubView(view), mapping[view] === "life", view);
  }
});

test("anchor order, icons, subtab order, defaults and remembered destinations", () => {
  assert.deepEqual(PRIMARY_ANCHORS.map((a) => a.id), ["today", "plan", "focus", "reflect", "life"]);
  assert.deepEqual(PRIMARY_ANCHORS.map((a) => a.icon), ["today", "inbox", "focus", "journal", "hubs"]);
  assert.deepEqual(getSubtabsForAnchor("today"), []);
  assert.deepEqual(getSubtabsForAnchor("focus"), []);
  assert.equal(getSubtabsForAnchor("plan"), PLAN_SUBTABS);
  assert.equal(getSubtabsForAnchor("reflect"), REFLECT_SUBTABS);
  assert.equal(getSubtabsForAnchor("life"), LIFE_HUB_TABS);
  assert.deepEqual(PLAN_SUBTABS.map((tab) => tab.id), ["inbox", "gtd", "prioritize", "time-blocks", "week"]);
  assert.equal(PLAN_SUBTABS[3].icon, "timeBlocks");
  assert.deepEqual(REFLECT_SUBTABS.map((tab) => [tab.id, tab.label, tab.shortLabel]), [
    ["reflection", "Daily Journal", "Journal"], ["review", "Weekly Review", "Review"],
  ]);
  assert.deepEqual(LIFE_HUB_TABS.map((tab) => tab.id), ["outcomes", "routines", "learning", "money", "health", "lifestyle"]);
  assert.deepEqual(PRIMARY_ANCHORS.map(({ id }) => resolveAnchorTargetView(id, {})),
    ["today", "inbox", "focus", "reflection", "outcomes"]);
  const memory = { plan: "week", reflect: "review", life: "health" } as const;
  assert.deepEqual(PRIMARY_ANCHORS.map(({ id }) => resolveAnchorTargetView(id, memory)),
    ["today", "week", "focus", "review", "health"]);
});

test("tomorrow uses the next loaded day and falls back to UTC across year and leap-day boundaries", () => {
  const data = snapshot();
  assert.equal(getTomorrowDate(data), tomorrow);
  data.week.days = [day(today), day("2026-12-30")];
  assert.equal(getTomorrowDate(data), "2026-12-30");
  data.reflection.today = "2026-12-31";
  data.week.days = [day("2026-12-31")];
  assert.equal(getTomorrowDate(data), "2027-01-01");
  data.reflection.today = "2028-02-28";
  assert.equal(getTomorrowDate(data), "2028-02-29");
  data.reflection.today = "invalid";
  assert.equal(getTomorrowDate(data), null);
});

test("open tasks use calendar date slices and offer Done only for known priorities or week tasks", () => {
  const data = snapshot();
  data.priorities = [priority("done", true), priority("late"), priority("due"), priority("future")];
  data.week.days[0].tasks.push({ ...priority("weekly"), scheduledFor: yesterday });
  data.prioritization.tasks = [
    task("done", yesterday), task("late", yesterday + "T23:45:00-06:00"), task("weekly", yesterday),
    task("other", yesterday), task("due", today + "T00:01:00+06:00"), task("future", tomorrow),
  ];
  const items = buildAttentionItems(data);
  assert.deepEqual(items.map((item) => item.title), ["late", "weekly", "other", "due"]);
  for (const item of items) {
    const overdue = item.title !== "due";
    assert.equal(item.category, overdue ? "task_overdue" : "task_due");
    assert.equal(item.view, overdue ? "week" : "today");
    assert.equal(item.icon, overdue ? "attention" : "today");
    assert.equal(item.urgency, "now");
    assert.equal(item.urgencyLabel, "Needs attention");
    const actions = [["Tomorrow", "reschedule_task"], ["Focus", "start_focus"]];
    if (item.title !== "other") actions.unshift(["Done", "complete_priority"]);
    if (overdue) actions.push(["Later", "snooze"]);
    assert.deepEqual(item.actions.map((action) => [action.label, action.kind]), actions);
    for (const action of item.actions) {
      if (action.kind === "snooze") {
        assert.equal(action.itemId, item.id);
        continue;
      }
      assert.ok("taskId" in action);
      assert.equal(action.taskId, item.title);
      if (action.kind === "complete_priority") assert.equal(action.title, item.title);
      if (action.kind === "reschedule_task") assert.equal(action.targetDate, tomorrow);
    }
  }
});

test("count fallbacks prefer dated matches and exclude completed, overdue and known future priorities", () => {
  const data = snapshot();
  data.priorities = [priority("done", true), ...["late", "future", "a", "b", "c", "due"].map((id) => priority(id))];
  data.prioritization.tasks = [task("late", yesterday), task("future", tomorrow), task("due", today)];
  data.dueTodayCount = 2;
  assert.deepEqual(buildAttentionItems(data).map((item) => item.title), ["late", "due", "a"]);
  data.dueTodayCount = 6;
  data.prioritization.tasks = [];
  assert.deepEqual(buildAttentionItems(data).map((item) => item.title), ["late", "future", "a"]);
});

test("overdue summary appears only without individual candidates, including after a snooze", () => {
  const data = snapshot();
  data.overdueCount = 2;
  const [summary] = buildAttentionItems(data);
  assert.equal(summary.id, "overdue-summary");
  assert.equal(summary.urgency, "now");
  checkNavigation(summary, "week", "Review week");
  data.week.backlog.push({ ...priority("backlog"), scheduledFor: null });
  data.prioritization.tasks = [task("backlog", yesterday)];
  const [item] = buildAttentionItems(data);
  assert.equal(item.actions[0].kind, "complete_priority");
  assert.deepEqual(buildAttentionItems(data, { snoozedIds: new Set([item.id]) }), []);
});

test("inbox uses individual capture payloads, a gentle overflow and the ten-capture threshold", () => {
  const data = snapshot();
  data.inboxItems = captures(3);
  const items = buildAttentionItems(data);
  assert.equal(items.length, 3);
  assert.ok(items.every((item) => item.category === "inbox" && item.urgency === "gentle" && item.view === "inbox"));
  const [promote, dismiss, clarify] = items[0].actions;
  assert.equal(items[0].id, "inbox:0");
  assert.deepEqual(items[0].actions.map((a) => a.label), ["Add to Today", "Let it go", "Clarify"]);
  assert.ok(promote.kind === "promote_inbox" && promote.inboxId === "0" && promote.body === "Note 0");
  assert.ok(dismiss.kind === "dismiss_inbox" && dismiss.inboxId === "0");
  assert.ok(clarify.kind === "navigate" && clarify.view === "gtd");
  data.inboxItems = captures(10);
  const large = buildAttentionItems(data);
  assert.deepEqual(large.map((item) => item.urgency), ["soon", "soon", "soon", "gentle"]);
  const overflow = large[3].actions[0];
  assert.ok(overflow.kind === "navigate" && overflow.view === "inbox");
  assert.match(large[3].title, /7/);
});

test("routine logs and overrides use the routine day and all three check-ins count", () => {
  const data = snapshot();
  data.routines.today = tomorrow;
  data.routines.routines = ["walk", "rested", "logged", "minimum"].map(routine);
  data.routines.routines[0].logs.push({ date: today, outcome: "complete" });
  data.routines.routines[1].logs.push({ date: tomorrow, outcome: "intentional_skip" });
  const items = buildAttentionItems(data, {
    routineOverrides: { [`logged:${tomorrow}`]: "complete", [`minimum:${tomorrow}`]: "minimum" },
  });
  assert.deepEqual(items.map((item) => item.id), ["routine:walk"]);
  const [item] = items;
  assert.equal(item.urgencyLabel, "Gentle reminder");
  assert.equal(item.view, "routines");
  assert.match(item.detail, /Minimum: One minute/);
  assert.deepEqual(item.actions.map((a) => {
    assert.equal(a.kind, "log_routine");
    assert.equal(a.routineId, "walk");
    return [a.label, a.outcome];
  }), [["Full", "complete"], ["Minimum", "minimum"], ["Rest", "intentional_skip"]]);
});

test("milestones include days zero through seven, prioritize days zero to two, and allow reopening", () => {
  const data = snapshot();
  const milestones = addMilestones(data, yesterday, null, "2027-01-05", "2027-01-04", today, "2026-12-30", "2026-12-31");
  milestones[4].completed = true;
  const items = buildAttentionItems(data);
  assert.deepEqual(items.map((item) => [item.id, item.urgency]), [
    ["milestone:5", "now"], ["milestone:3", "soon"], ["milestone:6", "soon"],
  ]);
  const reopened = buildAttentionItems(data, { milestoneOverrides: { "4": false } });
  assert.deepEqual(reopened.map((item) => item.id), ["milestone:4", "milestone:5", "milestone:3"]);
  const [done, open] = reopened[0].actions;
  assert.equal(reopened[0].view, "outcomes");
  assert.ok(done.kind === "complete_milestone" && done.milestoneId === "4" && done.title === "Step 4");
  assert.equal(done.label, "Mark done");
  assert.ok(open.kind === "navigate" && open.view === "outcomes" && open.label === "Outcomes");
});

test("only due GTD follow-ups and projects without a next action appear", () => {
  const data = snapshot();
  data.gtd.waitingFor = [yesterday, today, tomorrow, null].map((followUpOn, index) => ({
    id: String(index), title: `Waiting ${index}`, nextAction: "", list: "waiting_for", context: null,
    estimateMinutes: null, energy: "Low", projectId: null, delegatedTo: "Ari", followUpOn, reviewOn: null, version: 1,
  }));
  data.gtd.projects = [true, false].map((needsNextAction, index) => ({
    id: String(index), title: `Project ${index}`, desiredOutcome: "", openNextActions: index, needsNextAction,
  }));
  const items = buildAttentionItems(data);
  assert.deepEqual(items.map((item) => item.category), ["gtd_waiting", "gtd_waiting", "gtd_project"]);
  assert.deepEqual(items.map((item) => item.title), ["Waiting 0", "Waiting 1", "Project 0"]);
  for (const item of items) {
    assert.equal(item.urgency, "gentle");
    assert.equal(item.icon, "gtd");
    checkNavigation(item, "gtd", "Open GTD");
  }
});

test("weekly review appears only on Sunday while incomplete", () => {
  const data = snapshot();
  assert.deepEqual(buildAttentionItems(data), []);
  data.reflection.today = yesterday;
  const [review] = buildAttentionItems(data);
  assert.equal(review.id, "weekly-review");
  assert.equal(review.urgency, "soon");
  assert.equal(review.urgencyLabel, "Coming up");
  checkNavigation(review, "review", "Start review");
  data.review.completed = true;
  assert.deepEqual(buildAttentionItems(data), []);
});

test("money shows renewals in the next seven days and a negative balance with independent acknowledgement", () => {
  const data = snapshot();
  data.money.subscriptions = [yesterday, today, "2027-01-04", "2027-01-05", null].map((nextRenewalOn, index) => ({
    id: String(index), name: `Service ${index}`, currency: "EGP", amount: 100, cadence: "monthly", nextRenewalOn,
  }));
  data.money.safeToSpend = -25;
  const items = buildAttentionItems(data);
  assert.deepEqual(items.map((item) => [item.category, item.urgency]), [
    ["subscription", "now"], ["budget", "now"], ["subscription", "soon"],
  ]);
  assert.match(items[1].detail, /25 EGP/);
  for (const item of items) {
    assert.equal(item.icon, "money");
    checkNavigation(item, "money", "Review money", "Acknowledge");
  }
  data.money.safeToSpend = 0;
  assert.deepEqual(buildAttentionItems(data, { snoozedIds: new Set([items[0].id]) }), [items[2]]);
});

test("overrides and snoozes update totals, urgency, pill and grouped counts without mutating the snapshot", () => {
  const data = snapshot();
  data.reflection.today = yesterday;
  data.routines.routines = [routine("walk")];
  data.inboxItems = captures(1);
  addMilestones(data, today);
  data.money.safeToSpend = -10;
  const original = structuredClone(data);
  const items = buildAttentionItems(data);
  assert.deepEqual(summarizeAttention([...items].reverse()), {
    total: 5, nowCount: 2, soonCount: 1, gentleCount: 2, topUrgency: "now", pillLabel: "2 need attention",
    byAnchor: { today: 0, plan: 1, focus: 0, reflect: 1, life: 3 },
    byView: { inbox: 1, routines: 1, outcomes: 1, review: 1, money: 1 },
  });
  const options = {
    milestoneOverrides: { "0": true },
    routineOverrides: { [`walk:${today}`]: "intentional_skip" },
    snoozedIds: new Set<string>(),
  } as const;
  const one = summarizeAttention(buildAttentionItems(data, options));
  assert.equal(one.pillLabel, "1 needs attention");
  assert.equal(one.byAnchor.life, 1);
  assert.deepEqual(one.byView, { inbox: 1, review: 1, money: 1 });
  options.snoozedIds.add("budget");
  const soon = summarizeAttention(buildAttentionItems(data, options));
  assert.equal(soon.topUrgency, "soon");
  assert.equal(soon.pillLabel, "2 waiting");
  assert.equal(soon.byAnchor.life, 0);
  options.snoozedIds.add("weekly-review");
  const gentle = summarizeAttention(buildAttentionItems(data, options));
  assert.equal(gentle.topUrgency, "gentle");
  assert.equal(gentle.pillLabel, "1 waiting");
  assert.deepEqual(gentle.byView, { inbox: 1 });
  assert.deepEqual(data, original);
});

test("snoozing frees category and overall slots, with urgent cards first even when discovered last", () => {
  const data = snapshot();
  data.prioritization.tasks = ["a", "b", "c", "d"].map((id) => task(id, yesterday));
  data.routines.routines = ["a", "b", "c", "d"].map(routine);
  data.inboxItems = captures(5);
  data.gtd.projects = Array.from({ length: 10 }, (_, index) => ({
    id: String(index), title: `Project ${index}`, desiredOutcome: "", openNextActions: 0, needsNextAction: true,
  }));
  data.money.safeToSpend = -1;
  const items = buildAttentionItems(data);
  assert.equal(items.length, 14);
  const actionIds = items.flatMap((item) => item.actions.map((action) => action.id));
  assert.equal(new Set(actionIds).size, actionIds.length);
  assert.equal(items[3].category, "budget");
  assert.equal(items.at(-1)?.title, "Project 2");
  const snoozedIds = new Set([items[0].id, "routine:a", "inbox:0", items[11].id]);
  const visible = buildAttentionItems(data, { snoozedIds });
  assert.equal(visible.length, 14);
  assert.ok(visible.every((item) => !snoozedIds.has(item.id)));
  assert.deepEqual(visible.filter((item) => item.category === "task_overdue").map((item) => item.title), ["b", "c", "d"]);
  assert.deepEqual(visible.filter((item) => item.category === "routine").map((item) => item.title), ["b", "c", "d"]);
  assert.ok(visible.some((item) => item.id === "inbox:3"));
  assert.equal(visible.at(-1)?.title, "Project 3");
});

test("clear attention initializes all five anchor counters", () => {
  assert.deepEqual(summarizeAttention(buildAttentionItems(snapshot())), {
    total: 0, nowCount: 0, soonCount: 0, gentleCount: 0, topUrgency: "clear", pillLabel: "All clear",
    byView: {}, byAnchor: { today: 0, plan: 0, focus: 0, reflect: 0, life: 0 },
  });
});
