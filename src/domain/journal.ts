export type JournalMode = "quick" | "guided" | "free";

export class JournalConflictError extends Error {
  constructor() { super("Journal version conflict"); this.name = "JournalConflictError"; }
}

export type JournalSaveStatus = "idle" | "dirty" | "saving" | "saved" | "error" | "conflict";
type SavedJournalVersion = { id: string; version: number; updatedAt: string };

export class SerializedJournalAutosave<T> {
  private revision = 0;
  private persistedRevision = 0;
  private latest: T | null = null;
  private active: Promise<void> | null = null;
  private readonly save: (value: T, expectedVersion: number) => Promise<SavedJournalVersion>;
  private readonly onStatus: (status: JournalSaveStatus) => void;
  private readonly onSaved?: (value: T, saved: SavedJournalVersion, isLatest: boolean) => void;
  currentVersion: number;
  lastSaved: SavedJournalVersion | null = null;

  constructor(
    initialVersion: number,
    save: (value: T, expectedVersion: number) => Promise<SavedJournalVersion>,
    onStatus: (status: JournalSaveStatus) => void,
    onSaved?: (value: T, saved: SavedJournalVersion, isLatest: boolean) => void,
  ) { this.currentVersion = initialVersion; this.save = save; this.onStatus = onStatus; this.onSaved = onSaved; }

  edit(value: T) {
    this.latest = value;
    this.revision += 1;
    this.onStatus("dirty");
  }

  reset(version = 0) {
    this.revision = 0;
    this.persistedRevision = 0;
    this.latest = null;
    this.currentVersion = version;
    this.lastSaved = null;
    this.onStatus(version > 0 ? "saved" : "idle");
  }

  /**
   * Adopts a version saved outside this queue, such as by a connected assistant.
   * Ignored while a local edit is pending or saving, so the server can still detect the conflict.
   */
  syncServerVersion(version: number) {
    if (this.active || this.persistedRevision < this.revision) return;
    this.currentVersion = version;
    this.lastSaved = null;
  }

  flush() {
    if (!this.active) this.active = this.drain().finally(() => { this.active = null; });
    return this.active;
  }

  private async drain() {
    while (this.latest && this.persistedRevision < this.revision) {
      const targetRevision = this.revision;
      const target = this.latest;
      this.onStatus("saving");
      try {
        const saved = await this.save(target, this.currentVersion);
        this.currentVersion = saved.version;
        this.lastSaved = saved;
        this.persistedRevision = targetRevision;
        this.onSaved?.(target, saved, targetRevision === this.revision);
      } catch (error) {
        this.onStatus(error instanceof JournalConflictError ? "conflict" : "error");
        return;
      }
      this.onStatus(this.persistedRevision === this.revision ? "saved" : "dirty");
    }
  }
}

export type JournalEntry = {
  id: string;
  date: string;
  mode: JournalMode;
  body: string;
  moodRating: number | null;
  energyRating: number | null;
  win: string;
  challenge: string;
  lesson: string;
  tomorrow: string;
  gratitude: string;
  tags: string[];
  version: number;
  updatedAt: string;
};

type JournalContent = Pick<JournalEntry, "body" | "moodRating" | "energyRating" | "win" | "challenge" | "lesson" | "tomorrow" | "gratitude" | "tags">;

export function journalHasContent(entry: JournalContent) {
  return entry.moodRating !== null || entry.energyRating !== null || entry.tags.length > 0 ||
    [entry.body, entry.win, entry.challenge, entry.lesson, entry.tomorrow, entry.gratitude].some((value) => value.trim().length > 0);
}

// The same limits the save action enforces, so a merge that cannot be saved is never offered as done.
const JOURNAL_TEXT_LIMITS = { body: 10000, win: 1000, challenge: 1000, lesson: 1500, tomorrow: 1500, gratitude: 1500 } as const;
const JOURNAL_TAG_LIMIT = 12;

/**
 * Adds an unsaved draft below a newer server entry. `base` is the entry the draft started from:
 * anything the draft left unchanged follows the server, so existing text is not repeated.
 * Returns null when the combined entry would be too long to save.
 */
export function mergeJournalDraft(server: JournalEntry, draft: JournalEntry, base: JournalEntry): JournalEntry | null {
  const merged: JournalEntry = {
    ...server,
    mode: draft.mode === base.mode ? server.mode : draft.mode,
    moodRating: draft.moodRating === base.moodRating ? server.moodRating : draft.moodRating,
    energyRating: draft.energyRating === base.energyRating ? server.energyRating : draft.energyRating,
    tags: [...new Set([...server.tags, ...draft.tags])],
  };
  for (const field of Object.keys(JOURNAL_TEXT_LIMITS) as Array<keyof typeof JOURNAL_TEXT_LIMITS>) {
    merged[field] = appendDraftText(server[field], draft[field], base[field]);
    if (merged[field].trim().length > JOURNAL_TEXT_LIMITS[field]) return null;
  }
  return merged.tags.length > JOURNAL_TAG_LIMIT ? null : merged;
}

/** Ignores the whitespace, tag case, and tag order that saving normalizes. */
export function journalContentMatches(a: JournalEntry, b: JournalEntry) {
  const tags = (entry: JournalEntry) => entry.tags.map((tag) => tag.trim().toLowerCase()).sort().join(",");
  return a.mode === b.mode && a.moodRating === b.moodRating && a.energyRating === b.energyRating && tags(a) === tags(b)
    && (Object.keys(JOURNAL_TEXT_LIMITS) as Array<keyof typeof JOURNAL_TEXT_LIMITS>).every((field) => a[field].trim() === b[field].trim());
}

function appendDraftText(server: string, draft: string, base: string) {
  if (!draft.trim() || draft.trim() === base.trim() || draft.trim() === server.trim()) return server;
  if (!server.trim()) return draft;
  return `${server}\n\n${draft}`;
}

export function filterJournalEntries(entries: JournalEntry[], filters: { query: string; mood: number | null; tag: string }) {
  const query = filters.query.trim().toLocaleLowerCase();
  const tag = filters.tag.trim().toLocaleLowerCase();
  return entries.filter((entry) => {
    if (filters.mood !== null && entry.moodRating !== filters.mood) return false;
    if (tag && !entry.tags.some((value) => value.toLocaleLowerCase() === tag)) return false;
    if (!query) return true;
    return [entry.body, entry.win, entry.challenge, entry.lesson, entry.tomorrow, entry.gratitude, ...entry.tags]
      .some((value) => value.toLocaleLowerCase().includes(query));
  });
}

export function buildJournalPatterns(entries: JournalEntry[]) {
  const moods = entries.flatMap((entry) => entry.moodRating === null ? [] : [entry.moodRating]);
  const energy = entries.flatMap((entry) => entry.energyRating === null ? [] : [entry.energyRating]);
  const counts = new Map<string, number>();
  for (const entry of entries) for (const tag of new Set(entry.tags.map((value) => value.trim().toLocaleLowerCase()).filter(Boolean))) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return {
    reflectedDays: entries.length,
    averageMood: average(moods),
    averageEnergy: average(energy),
    winsCaptured: entries.filter((entry) => entry.win.trim()).length,
    commonTags: [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)).slice(0, 8),
  };
}

function average(values: number[]) {
  return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 10) / 10 : null;
}
