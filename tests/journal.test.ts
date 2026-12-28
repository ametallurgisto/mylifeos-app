import test from "node:test";
import assert from "node:assert/strict";
import { buildJournalPatterns, filterJournalEntries, journalHasContent, SerializedJournalAutosave } from "../src/domain/journal.ts";

const entries = [
  { id: "1", date: "2026-10-10", mode: "guided" as const, body: "A calm walk helped", moodRating: 4, energyRating: 3, win: "Protected focus", challenge: "Too many tabs", lesson: "Start smaller", tomorrow: "Close spare tabs", gratitude: "A quiet room", tags: ["focus", "calm"], version: 3, updatedAt: "2026-10-10T20:00:00Z" },
  { id: "2", date: "2026-10-08", mode: "quick" as const, body: "Low energy but still moved", moodRating: 3, energyRating: 2, win: "Took a walk", challenge: "Late start", lesson: "", tomorrow: "", gratitude: "", tags: ["energy"], version: 1, updatedAt: "2026-10-08T20:00:00Z" },
];

test("journal treats a single sentence or signal as useful content", () => {
  assert.equal(journalHasContent({ ...entries[0], body: "one sentence", moodRating: null, energyRating: null, win: "", challenge: "", lesson: "", tomorrow: "", gratitude: "", tags: [] }), true);
  assert.equal(journalHasContent({ ...entries[0], body: "", moodRating: 2, energyRating: null, win: "", challenge: "", lesson: "", tomorrow: "", gratitude: "", tags: [] }), true);
  assert.equal(journalHasContent({ ...entries[0], body: "", moodRating: null, energyRating: null, win: "", challenge: "", lesson: "", tomorrow: "", gratitude: "", tags: [] }), false);
});

test("journal search is case-insensitive and includes prompts and tags", () => {
  assert.deepEqual(filterJournalEntries(entries, { query: "FOCUS", mood: null, tag: "" }).map((entry) => entry.id), ["1"]);
  assert.deepEqual(filterJournalEntries(entries, { query: "", mood: 3, tag: "" }).map((entry) => entry.id), ["2"]);
  assert.deepEqual(filterJournalEntries(entries, { query: "", mood: null, tag: "energy" }).map((entry) => entry.id), ["2"]);
});

test("patterns are deterministic summaries, not interpretations", () => {
  assert.deepEqual(buildJournalPatterns(entries), {
    reflectedDays: 2,
    averageMood: 3.5,
    averageEnergy: 2.5,
    winsCaptured: 2,
    commonTags: [{ tag: "calm", count: 1 }, { tag: "energy", count: 1 }, { tag: "focus", count: 1 }],
  });
});

test("autosave serializes an edit made while an older request is in flight", async () => {
  const requests: Array<{ body: string; version: number; resolve: (value: { id: string; version: number; updatedAt: string }) => void }> = [];
  const statuses: string[] = [];
  const visibleBodies: string[] = [];
  const queue = new SerializedJournalAutosave(
    1,
    (entry: { body: string }, version) => new Promise((resolve) => requests.push({ body: entry.body, version, resolve })),
    (status) => statuses.push(status),
    (entry, _saved, isLatest) => { if (isLatest) visibleBodies.push(entry.body); },
  );
  queue.edit({ body: "first" });
  const flushing = queue.flush();
  await new Promise((resolve) => setImmediate(resolve));
  queue.edit({ body: "newer" });
  requests[0].resolve({ id: "entry", version: 2, updatedAt: "now" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests[1].body, "newer");
  assert.equal(requests[1].version, 2);
  assert.notEqual(statuses.at(-1), "saved");
  assert.deepEqual(visibleBodies, []);
  requests[1].resolve({ id: "entry", version: 3, updatedAt: "later" });
  await flushing;
  assert.equal(statuses.at(-1), "saved");
  assert.equal(queue.currentVersion, 3);
  assert.deepEqual(visibleBodies, ["newer"]);
});

test("autosave restarts at version zero after permanent deletion", async () => {
  const statuses: string[] = [];
  const versions: number[] = [];
  const queue = new SerializedJournalAutosave(
    4,
    async (_entry: { body: string }, expectedVersion) => {
      versions.push(expectedVersion);
      return { id: "replacement", version: expectedVersion + 1, updatedAt: "later" };
    },
    (status) => statuses.push(status),
  );

  queue.reset();
  queue.edit({ body: "new entry after delete" });
  await queue.flush();

  assert.deepEqual(versions, [0]);
  assert.equal(queue.currentVersion, 1);
  assert.equal(statuses.at(-1), "saved");
});
