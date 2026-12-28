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
