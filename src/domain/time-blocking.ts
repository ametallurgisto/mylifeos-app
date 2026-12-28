export type TimeBlockType = "focus" | "admin" | "personal" | "buffer";
export type TimeBlockStatus = "planned" | "completed" | "moved" | "skipped" | "released";

export const TIME_BLOCK_DURATIONS = [15, 25, 50, 90] as const;

export type TimeBlock = {
  id: string;
  taskId: string | null;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  blockType: TimeBlockType;
  status: TimeBlockStatus;
  timezone: string;
  version: number;
};

export type TimeBlockingSnapshot = {
  today: string;
  timezone: string;
  days: Array<{ date: string; label: string; dayNumber: string; isToday: boolean }>;
  blocks: TimeBlock[];
  capacityMinutes: number;
};

export type SaveTimeBlockInput = {
  id?: string;
  expectedVersion?: number;
  taskId: string | null;
  title: string;
  description: string;
  localStart: string;
  durationMinutes: number;
  blockType: TimeBlockType;
  timezone: string;
  allowOverlap: boolean;
};

export type TimeBlockMutationInput = { id: string; expectedVersion: number };

export function buildLocalDateTime(date: string, time: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("Choose a valid local date and time.");
  return `${date}T${time}:00`;
}

export function timeBlockDurationMinutes(block: Pick<TimeBlock, "startsAt" | "endsAt">) {
  return Math.max(0, Math.round((new Date(block.endsAt).getTime() - new Date(block.startsAt).getTime()) / 60000));
}

export function detectTimeBlockConflicts(blocks: TimeBlock[], startsAt: string, endsAt: string, excludeId?: string) {
  const start = new Date(startsAt).getTime();
  const end = new Date(endsAt).getTime();
  return blocks.filter((block) => block.id !== excludeId && block.status !== "released" && new Date(block.startsAt).getTime() < end && new Date(block.endsAt).getTime() > start);
}

export function isWithinLoadedWeek(date: string, firstDay: string, lastDay: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= firstDay && date <= lastDay;
}

export function deduplicatedScheduledMinutes(
  tasks: Array<{ id: string; estimateMinutes: number; completed?: boolean }>,
  events: Array<{ taskId?: string | null; startsAt: string; endsAt: string }>,
) {
  const linkedTaskIds = new Set(events.flatMap((event) => event.taskId ? [event.taskId] : []));
  const taskMinutes = tasks.filter((task) => !task.completed && !linkedTaskIds.has(task.id)).reduce((sum, task) => sum + task.estimateMinutes, 0);
  const eventMinutes = events.reduce((sum, event) => sum + Math.max(0, Math.round((new Date(event.endsAt).getTime()-new Date(event.startsAt).getTime())/60000)), 0);
  return taskMinutes+eventMinutes;
}
