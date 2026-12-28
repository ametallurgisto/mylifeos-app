import assert from "node:assert/strict";
import test from "node:test";
import {
  buildEnergyAdaptation, buildFreshStartPlan, buildLivingSignals, buildShutdownSummary, inferDayEnergyMode,
} from "../src/domain/daily-intelligence.ts";
import type { FocusSession } from "../src/domain/focus-session.ts";
import type { HealthMetric, PlannerSnapshot, Priority, ReflectionEntry, Routine, RoutineOutcome } from "../src/domain/planner.ts";
import { parseSmartCapture } from "../src/domain/smart-capture.ts";

const today = "2026-12-28"; // Monday
const yesterday = "2026-12-27";

test("task preview combines date, duration and energy without changing acronyms or raw input", () => {
  const raw = "  prepare   API notes for 45 min, tomorrow #HIGH  ";
  const parsed = parseSmartCapture(raw, today);
  assert.equal(parsed.raw, raw);
  assert.equal(parsed.kind, "task");
  assert.equal(parsed.cleanTitle, "Prepare API notes");
  assert.equal(parsed.targetDate, "2026-12-29");
  assert.equal(parsed.estimateMinutes, 45);
  assert.equal(parsed.energy, "High");
  assert.deepEqual(parsed.chips.map((chip) => chip.label), ["Task · Tomorrow", "45 min", "High energy"]);
});

test("all time units promote tasks, including default-length estimates, rounded hours and bounds", () => {
  for (const [duration, minutes] of [
    ["1h", 60], ["1 hr", 60], ["2 HRS", 120], ["1.51 hour", 91], ["1.5 hours", 90], ["8h", 240],
    ["25m", 25], ["0 min", 5], ["16 mins", 16], ["1 minute", 5], ["900 minutes", 240],
  ] as const) {
    const parsed = parseSmartCapture(`write draft ${duration}`, today);
    assert.deepEqual([parsed.kind, parsed.cleanTitle, parsed.estimateMinutes], ["task", "Write draft", minutes], duration);
  }
  const time = parseSmartCapture("spent 30 min reading", today);
  assert.deepEqual([time.kind, time.amount, time.estimateMinutes], ["task", null, 30]);
});

test("energy words, tags and explicit task markers promote even without a date", () => {
  for (const [token, energy] of [
    ["#low", "Low"], ["#medium", "Medium"], ["#med", "Medium"], ["#high", "High"],
    ["low energy", "Low"], ["medium energy", "Medium"], ["High Energy", "High"], ["deep work", "High"],
    ["#task", "Medium"], ["!", "Medium"], ["! #task", "Medium"],
  ]) {
    const parsed = parseSmartCapture(`${token} review PR`, today);
    assert.deepEqual([parsed.kind, parsed.energy, parsed.cleanTitle], ["task", energy, "Review PR"], token);
  }
});

test("calendar dates use the next strict weekday, including year boundaries and leap days", () => {
  const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const dates = ["2027-01-04", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"];
  for (const [index, day] of weekdays.entries()) {
    for (const name of [day, day.slice(0, 3).toLowerCase()]) {
      const parsed = parseSmartCapture(`call Sam on ${name}`, today);
      assert.deepEqual([parsed.kind, parsed.cleanTitle, parsed.targetDate, parsed.targetDateLabel],
        ["task", "Call Sam", dates[index], day], name);
    }
  }
  for (const [token, date, label] of [
    ["today", today, "Today"], ["TMR", "2026-12-29", "Tomorrow"], ["next week", "2027-01-04", "Next week"],
  ]) {
    const parsed = parseSmartCapture(`call Sam ${token}`, today);
    assert.deepEqual([parsed.cleanTitle, parsed.targetDate, parsed.targetDateLabel], ["Call Sam", date, label]);
  }
  assert.equal(parseSmartCapture("call tomorrow", "2028-02-28").targetDate, "2028-02-29");
});

test("plain notes stay in the inbox and empty, punctuation-only and fully stripped titles fall back safely", () => {
  const raw = "  read the Mondayish   newsletter about sunshine ";
  assert.deepEqual(parseSmartCapture(raw, today, "EGP"), {
    raw, kind: "inbox", cleanTitle: "Read the Mondayish newsletter about sunshine", estimateMinutes: 25,
    energy: "Medium", targetDate: null, targetDateLabel: null, amount: null, currency: "EGP", quantity: "", url: "",
    chips: [{ id: "intent", label: "Inbox capture", tone: "neutral" }],
  });
  for (const [input, title] of [["", ""], ["    ", ""], [" ... ", "..."], ["!!!", "!!!"], [" tomorrow ", "Tomorrow"]]) {
    assert.equal(parseSmartCapture(input, today).cleanTitle, title);
  }
  assert.equal(parseSmartCapture("keep the lights on", today).cleanTitle, "Keep the lights on");
});

test("shopping commands and tags preserve optional quantities and take precedence over dates", () => {
  for (const [input, quantity, title] of [
    ["Buy 2 bags spinach", "2 bags", "Spinach"], ["shop 3 packs rice", "3 packs", "Rice"],
    ["groceries: 6 eggs", "6", "Eggs"], ["#shop 1 bottle of milk", "1 bottle", "Milk"],
    ["x2 pens #shopping", "x2", "Pens"], ["soap #shop", "", "Soap"], ["buy fruit tomorrow", "", "Fruit"],
  ]) {
    const parsed = parseSmartCapture(input, today);
    assert.deepEqual([parsed.kind, parsed.quantity, parsed.cleanTitle], ["shopping", quantity, title], input);
    assert.equal(parsed.chips[0].label, quantity ? "Shopping · " + quantity : "Shopping");
  }
});

test("money commands parse symbols, ISO codes on either side, decimals and the supplied currency", () => {
  for (const [input, kind, amount, currency, title] of [
    ["spent $42 on groceries", "expense", 42, "USD", "Groceries"],
    ["paid €18 at IKEA", "expense", 18, "EUR", "IKEA"],
    ["expense £12 for lunch", "expense", 12, "GBP", "Lunch"],
    ["spent EGP 250 on taxi", "expense", 250, "EGP", "Taxi"],
    ["paid 42 USD for coffee", "expense", 42, "USD", "Coffee"],
    ["spent 42.50 for gas", "expense", 42.5, "EGP", "Gas"],
    ["earned 1,200.25 usd from work", "income", 1200.25, "USD", "Work"],
    ["income £300 freelance", "income", 300, "GBP", "Freelance"],
    ["received 250 EGP from Sam", "income", 250, "EGP", "Sam"],
    ["+$500 bonus", "income", 500, "USD", "Bonus"],
  ] as const) {
    const parsed = parseSmartCapture(input, today, "EGP");
    assert.deepEqual([parsed.kind, parsed.amount, parsed.currency, parsed.cleanTitle], [kind, amount, currency, title], input);
  }
  assert.equal(parseSmartCapture("spent $42 on groceries", today).chips[0].label, "Expense · $42");
  assert.equal(parseSmartCapture("+$500", today).chips[0].label, "Income · $500");
  assert.equal(parseSmartCapture("paid attention", today).kind, "inbox");
});

test("learning tags and links remove the leading verb and protect URL components from token parsing", () => {
  const url = "https://example.org/tomorrow/1h?q=ABC#high";
  const parsed = parseSmartCapture(`watch NASA launch ${url}.`, today);
  assert.deepEqual([parsed.kind, parsed.url, parsed.cleanTitle, parsed.targetDate, parsed.energy, parsed.estimateMinutes],
    ["learning", url, "NASA launch", null, "Medium", 25]);
  assert.equal(parsed.chips[0].label, "Learning · Link");
  for (const input of ["read algebra #learn", "study algebra #learning", "learn algebra http://example.com"]) {
    const result = parseSmartCapture(input, today);
    assert.deepEqual([result.kind, result.cleanTitle], ["learning", "Algebra"], input);
  }
  assert.equal(parseSmartCapture("read algebra", today).kind, "inbox");
});

function snapshot(): PlannerSnapshot {
  return {
    userName: "Test", guidedMode: false, reducedMotion: false, dateLabel: today,
    priorities: [], schedule: [], inboxItems: [], inboxCount: 0, dueTodayCount: 0, overdueCount: 0,
    scheduledMinutes: 0, timeBlockedTaskIds: [], availableMinutes: 101,
    week: { label: "", days: [], backlog: [] },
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
      monthLabel: "", currency: "USD", income: 0, spent: 0, planned: 0, safeToSpend: 0,
      budgets: [], transactions: [], subscriptions: [], upcomingCommitments: 0,
    },
    health: { metrics: [], workouts: [], movementSessions: 0, movementMinutes: 0, signalsLogged: 0 },
    lifestyle: { shoppingItems: [], recipes: [], watchItems: [], openShoppingCount: 0, watchingCount: 0 },
    prioritization: { tasks: [], recommended: [], needsClarity: [] },
    focus: { current: null, recent: [] },
    timeBlocking: { today, timezone: "UTC", days: [], blocks: [], capacityMinutes: 101 },
    gtd: {
      inbox: [], nextActions: [], waitingFor: [], someday: [], projects: [], reference: [],
      counts: { tasks: 0, projects: 0, reference: 0 },
    },
  };
}

function metric(name: string, value: number | null): HealthMetric {
  return {
    id: name, name, unit: name === "Sleep" ? "hours" : "/ 5", valueType: "number",
    entries: [{ id: name, measuredAt: today, numericValue: value, textValue: null, booleanValue: null, note: "" }],
  };
}

function reflection(date: string, energyRating: number | null): ReflectionEntry {
  return {
    id: date, date, body: "", moodRating: null, energyRating, win: "", challenge: "", lesson: "", tomorrow: "",
    gratitude: "", tags: [], mode: "quick", version: 1, updatedAt: date,
  };
}

function priority(id: string, energy: Priority["energy"], estimateMinutes: number, completed = false): Priority {
  return { id, title: id, nextAction: "", energy, estimateMinutes, completed };
}

test("energy inference uses inclusive boundaries and low signals take precedence", () => {
  const data = snapshot();
  assert.deepEqual(inferDayEnergyMode(data), { mode: "steady", reason: "Steady baseline — adjust anytime" });
  for (const [sleep, energy, mode] of [
    [5.9, 5, "low"], [8, 2, "low"], [6, 3, "steady"], [7.49, 4, "steady"], [7.5, 4, "peak"],
    [null, 4.5, "peak"], [null, 4, "steady"], [8, null, "steady"], [null, null, "steady"],
  ] as const) {
    data.health.metrics = [metric("Sleep", sleep), metric("Morning energy", energy)];
    assert.equal(inferDayEnergyMode(data).mode, mode, `sleep ${sleep}, energy ${energy}`);
  }
});

test("energy inference picks the latest numeric measurements and falls back to the latest rated reflection", () => {
  const data = snapshot();
  const sleep = metric("Sleep", 7.2);
  sleep.entries.unshift({ ...sleep.entries[0], measuredAt: yesterday, numericValue: 4 });
  data.health.metrics = [sleep];
  data.reflection.recentEntries = [reflection("2026-12-26", 5), reflection(yesterday, 1), reflection(today, null)];
  assert.equal(inferDayEnergyMode(data).mode, "low");
  data.reflection.todayEntry = reflection(today, 5);
  assert.equal(inferDayEnergyMode(data).mode, "peak");
  data.health.metrics.push(metric("Morning energy", 3));
  assert.deepEqual(inferDayEnergyMode(data), { mode: "steady", reason: "Based on 7.2h sleep & 3/5 morning energy" });
});

test("energy adaptation partitions stably, respects manual mode, and never recommends a finished task", () => {
  const data = snapshot();
  data.health.metrics = [metric("Sleep", 5)];
  const tasks = Object.freeze([
    priority("done", "Low", 5, true), priority("a", "High", 40), priority("b", "Low", 20),
    priority("c", "Medium", 15), priority("d", "Low", 10), priority("done2", "High", 15, true),
  ]);
  for (const [mode, order, preset, capacity] of [
    [null, ["b", "d", "a", "c", "done", "done2"], "just_start", 66],
    ["steady", ["c", "a", "b", "d", "done", "done2"], "classic", 101],
    ["peak", ["a", "b", "c", "d", "done", "done2"], "deep", 101],
  ] as const) {
    const result = buildEnergyAdaptation(data, tasks, mode);
    assert.equal(result.inferredMode, "low");
    assert.equal(result.activeMode, mode ?? "low");
    assert.deepEqual(result.orderedPriorities.map((item) => item.id), order);
    assert.equal(result.recommendedTask?.id, order[0]);
    assert.equal(result.recommendedPreset, preset);
    assert.equal(result.targetCapacityMinutes, capacity);
  }
  assert.equal(buildEnergyAdaptation(data, tasks.slice(0, 2), "low").recommendedTask, tasks[1]);
  const fallback = buildEnergyAdaptation(data, [tasks[1], tasks[3]], "low");
  assert.equal(fallback.recommendedTask, tasks[3]);
  assert.deepEqual(fallback.orderedPriorities, [tasks[1], tasks[3]]);
  assert.equal(buildEnergyAdaptation(data, [tasks[0]], "peak").recommendedTask, null);
});

function routine(id: string, outcome?: RoutineOutcome, date = today): Routine {
  return {
    id, title: id, minimumVersion: "One minute", cadenceLabel: "Daily", targetPerWeek: 7,
    logs: outcome ? [{ date, outcome }] : [],
  };
}

test("cross-hub signals use live values and dated routine overrides instead of cached totals", () => {
  const data = snapshot();
  data.health.metrics = [metric("Sleep", 7.2), metric("Morning energy", 3)];
  data.routines.routines = [routine("walk", "minimum"), routine("read"), routine("write", "complete", yesterday)];
  data.money.safeToSpend = 207.5;
  data.outcomes.activeProjectCount = 2;
  data.outcomes.nextMilestoneCount = 1;
  const signals = buildLivingSignals(data, { [`read:${today}`]: "complete", [`write:${yesterday}`]: "minimum" });
  assert.deepEqual(signals.map((signal) => signal.view), ["health", "routines", "money", "outcomes"]);
  assert.deepEqual(signals.map((signal) => signal.icon), signals.map((signal) => signal.view));
  assert.deepEqual(signals.map((signal) => signal.value), ["7.2h sleep", "2/3", "$207.50", "2 active projects"]);
  assert.equal(signals[0].detail, "3/5 morning energy");
  assert.equal(signals[3].detail, "1 upcoming milestone");
  assert.equal(buildLivingSignals(data)[1].value, "1/3");
});

test("fresh start packs short lower-energy work first, skips overflow, and ignores completed tasks", () => {
  const tasks = Object.freeze([
    priority("high", "High", 5), priority("long", "Low", 40), priority("done", "Low", 1, true),
    priority("mid", "Medium", 15), priority("short", "Low", 10), priority("extra", "Medium", 20),
  ]);
  assert.deepEqual(buildFreshStartPlan(tasks, 30), {
    remainingMinutes: 30, keepIds: ["short", "mid", "high"], moveIds: ["long", "extra"], keptMinutes: 30, movedMinutes: 60,
  });
  assert.deepEqual(buildFreshStartPlan(tasks, 90), {
    remainingMinutes: 90, keepIds: ["short", "long", "mid", "extra", "high"], moveIds: [], keptMinutes: 90, movedMinutes: 0,
  });
});

test("fresh start keeps the smallest open task even when none fit", () => {
  const done = priority("done", "Low", 1, true);
  const tasks = [priority("long", "Low", 40), priority("short", "High", 5), done];
  assert.deepEqual(buildFreshStartPlan(tasks, 2), {
    remainingMinutes: 2, keepIds: ["short"], moveIds: ["long"], keptMinutes: 5, movedMinutes: 40,
  });
  assert.deepEqual(buildFreshStartPlan([done], 0), {
    remainingMinutes: 0, keepIds: [], moveIds: [], keptMinutes: 0, movedMinutes: 0,
  });
});

function session(id: string, focusedSeconds: number, start: string, end: string | null): FocusSession {
  return {
    id, taskId: null, taskTitle: "", label: "", plannedSeconds: 1500, remainingSeconds: 1500 - focusedSeconds,
    focusedSeconds, status: end ? "completed" : "paused", endReason: end ? "finished_early" : null, version: 1,
    startedAt: start + "T23:50:00Z", completedAt: end ? end + "T00:10:00Z" : null,
    endsAt: null, pausedAt: null, lastResumedAt: null, interruptionCount: 0,
  };
}

test("shutdown counts either focus date once, sums before rounding and applies both kinds of routine change", () => {
  const data = snapshot();
  const priorities = [priority("open", "Low", 10), priority("done", "High", 20, true)];
  data.focus.recent = [
    session("overnight", 1200, yesterday, today), session("old", 900, "2026-12-26", yesterday),
    session("late", 325, today, "2026-12-29"),
  ];
  data.focus.current = session("current", 145, today, null);
  data.routines.routines = [
    routine("walk", "complete"), routine("read", "intentional_skip"), routine("stretch", "minimum"),
    routine("write", "complete", yesterday), routine("cook", "complete"),
  ];
  const overrides = { [`walk:${today}`]: "intentional_skip", [`read:${today}`]: "minimum" } as const;
  assert.deepEqual(buildShutdownSummary(data, priorities, overrides), {
    completedCount: 1, openCount: 1, focusedMinutesToday: 28, routinesHonoredToday: 3, routinesTotal: 5,
    suggestedWin: "I finished 1 priority today.",
  });
  data.focus.recent.push(data.focus.current);
  assert.equal(buildShutdownSummary(data, [], overrides).focusedMinutesToday, 28);
  assert.match(buildShutdownSummary(data, []).suggestedWin, /28 min of focus/);
});

test("shutdown gives a calm reflection prompt even without tasks or logs", () => {
  const data = snapshot();
  assert.deepEqual(buildShutdownSummary(data, []), {
    completedCount: 0, openCount: 0, focusedMinutesToday: 0, routinesHonoredToday: 0, routinesTotal: 0,
    suggestedWin: "I took a moment to close my day.",
  });
  data.routines.routines.push(routine("walk", "minimum"));
  assert.match(buildShutdownSummary(data, []).suggestedWin, /routines/);
});
