import assert from "node:assert/strict";
import test from "node:test";

import { TIME_BLOCK_DURATIONS, buildLocalDateTime, deduplicatedScheduledMinutes, detectTimeBlockConflicts, isWithinLoadedWeek, timeBlockDurationMinutes, type TimeBlock } from "../src/domain/time-blocking.ts";

const block = (id: string, start: string, end: string): TimeBlock => ({
  id, taskId: null, title: id, description: "", startsAt: start, endsAt: end,
  blockType: "focus", status: "planned", timezone: "Africa/Cairo", version: 1,
});

test("Time Blocking offers the approved gentle duration presets", () => {
  assert.deepEqual(TIME_BLOCK_DURATIONS, [15, 25, 50, 90]);
});

test("duration and conflicts use half-open ranges so touching blocks do not conflict", () => {
  const first = block("first", "2026-10-08T08:00:00Z", "2026-10-08T08:25:00Z");
  const touching = block("touching", "2026-10-08T08:25:00Z", "2026-10-08T09:00:00Z");
  const overlap = block("overlap", "2026-10-08T08:20:00Z", "2026-10-08T08:40:00Z");
  assert.equal(timeBlockDurationMinutes(first), 25);
  assert.deepEqual(detectTimeBlockConflicts([first, touching], touching.startsAt, touching.endsAt, touching.id), []);
  assert.deepEqual(detectTimeBlockConflicts([first], overlap.startsAt, overlap.endsAt).map((item) => item.id), ["first"]);
});

test("local date and time values are normalized without depending on browser locale", () => {
  assert.equal(buildLocalDateTime("2026-10-08", "09:05"), "2026-10-08T09:05:00");
  assert.throws(() => buildLocalDateTime("2026-10-08", "25:00"));
});

test("the loaded week is the explicit scheduling boundary", () => {
  assert.equal(isWithinLoadedWeek("2026-10-08", "2026-10-05", "2026-10-11"), true);
  assert.equal(isWithinLoadedWeek("2026-10-12", "2026-10-05", "2026-10-11"), false);
});

test("a linked Time Block replaces rather than duplicates its task estimate in capacity", () => {
  assert.equal(deduplicatedScheduledMinutes(
    [{ id:"linked",estimateMinutes:25 },{ id:"open",estimateMinutes:40 },{ id:"done",estimateMinutes:30,completed:true }],
    [{ taskId:"linked",startsAt:"2026-10-08T08:00:00Z",endsAt:"2026-10-08T08:50:00Z" },{ taskId:null,startsAt:"2026-10-08T09:00:00Z",endsAt:"2026-10-08T09:15:00Z" }],
  ),105);
});
