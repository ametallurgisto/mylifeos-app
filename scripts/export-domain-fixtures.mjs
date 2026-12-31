// Regenerate with node --experimental-strip-types scripts/export-domain-fixtures.mjs
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseSmartCapture } from "../src/domain/smart-capture.ts";
import { buildAttentionItems, getTomorrowDate, summarizeAttention } from "../src/domain/attention.ts";
import { buildFreshStartPlan, inferDayEnergyMode } from "../src/domain/daily-intelligence.ts";
import { focusRemainingSeconds, resolveFocusDuration, transitionFocusSession } from "../src/domain/focus-session.ts";
import { deduplicatedScheduledMinutes, detectTimeBlockConflicts, timeBlockDurationMinutes } from "../src/domain/time-blocking.ts";

const today = "2026-12-31";
const at = (time) => today + "T" + time + ":00.000Z";

export function buildDomainFixtures() {
  const smartCapture = [
    "  prepare API notes tomorrow 45 min #high  ", "call Sam on Thursday", "buy 2 bags spinach",
    "spent EGP 250 on taxi", "earned 1,200.25 USD from work", "read https://example.org/guide", "فكرة جديدة",
  ].map((input) => ({ input, currency: "EGP", expected: parseSmartCapture(input, today, "EGP") }));

  const priorities = [
    { id: "a", title: "Write", nextAction: "Draft notes", estimateMinutes: 50, energy: "High", completed: false },
    { id: "b", title: "Call", nextAction: "Open contacts", estimateMinutes: 10, energy: "Low", completed: false },
    { id: "c", title: "Review", nextAction: "Read notes", estimateMinutes: 20, energy: "Medium", completed: true },
  ];
  const snapshot = {
    priorities, overdueCount: 1, dueTodayCount: 1,
    prioritization: { tasks: [{ id: "a", title: "Write", dueAt: "2026-12-30T12:00:00Z" }] },
    reflection: { today }, week: { days: [], backlog: [] }, review: { completed: false },
    routines: { today, routines: [{ id: "walk", title: "Walk", minimumVersion: "One minute", logs: [] }] },
    inboxItems: [{ id: "idea", body: "Sketch layout" }], outcomes: { goals: [] },
    gtd: { waitingFor: [], projects: [] }, money: { subscriptions: [], safeToSpend: 0 },
  };
  const items = buildAttentionItems(snapshot);
  const attention = { input: snapshot, expected: { tomorrow: getTomorrowDate(snapshot), items, summary: summarizeAttention(items) } };
  const dailyIntelligence = {
    freshStart: [0, 30, 60].map((remainingMinutes) => ({
      remainingMinutes, expected: buildFreshStartPlan(priorities, remainingMinutes),
    })),
    priorities,
    energy: [[5, 5], [7, 3], [8, 4]].map(([sleep, energyRating]) => {
      const input = {
        health: { metrics: [{ name: "Sleep", entries: [{ measuredAt: at("07:00"), numericValue: sleep }] }] },
        reflection: { today, todayEntry: { energyRating }, recentEntries: [] },
      };
      return { input, expected: inferDayEnergyMode(input) };
    }),
  };

  const session = {
    id: "s", taskId: "a", taskTitle: "Write", label: "Classic focus", status: "running", version: 1,
    plannedSeconds: 1500, remainingSeconds: 1500, focusedSeconds: 0, endReason: null, interruptionCount: 0,
    startedAt: at("09:00"), lastResumedAt: at("09:00"), endsAt: at("09:25"), pausedAt: null, completedAt: null,
  };
  let current = session;
  const focusSession = {
    durations: ["just_start", "classic", "deep", "custom"].map((preset) => {
      const customMinutes = preset === "custom" ? 37 : null;
      return { preset, customMinutes, expected: resolveFocusDuration(preset, customMinutes) };
    }),
    session,
    transitions: [["pause", "09:10"], ["resume", "09:15"], ["reconcile", "09:30"]].map(([type, time]) => {
      const now = at(time);
      const remainingBefore = focusRemainingSeconds(current, new Date(now));
      current = transitionFocusSession(current, { type }, new Date(now));
      return { type, now, remainingBefore, expected: current };
    }),
  };

  const blocks = [
    { id: "work", taskId: "a", startsAt: at("09:00"), endsAt: at("09:25"), status: "planned" },
    { id: "released", taskId: null, startsAt: at("09:20"), endsAt: at("10:00"), status: "released" },
  ];
  const timeBlocking = {
    blocks, tasks: priorities,
    scheduledMinutes: deduplicatedScheduledMinutes(priorities, blocks.filter((b) => b.status !== "released")),
    durationMinutes: blocks.map(timeBlockDurationMinutes),
    conflicts: [["09:20", "09:30"], ["09:25", "09:40"]].map(([start, end]) => ({
      startsAt: at(start), endsAt: at(end),
      expectedIds: detectTimeBlockConflicts(blocks, at(start), at(end)).map((b) => b.id),
    })),
  };
  return { today, smartCapture, attention, dailyIntelligence, focusSession, timeBlocking };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const directory = new URL("../shared/test-fixtures/", import.meta.url);
  await mkdir(directory, { recursive: true });
  await writeFile(new URL("domain-fixtures.json", directory), JSON.stringify(buildDomainFixtures(), null, 2) + "\n");
}
