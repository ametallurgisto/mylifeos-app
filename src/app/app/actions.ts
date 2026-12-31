"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { PlannerSearchResult, SearchDestination } from "@/domain/search";
import { getAuthenticatedPlannerContext } from "@/lib/planner-data";
import { JournalConflictError } from "@/domain/journal";

const prioritySchema = z.object({ id: z.string().uuid(), completed: z.boolean() });
const taskDecisionSchema = z.object({
  taskId: z.string().uuid(),
  urgent: z.boolean().nullable(),
  important: z.boolean().nullable(),
  impact: z.number().int().min(1).max(10).nullable(),
  effort: z.number().int().min(1).max(10).nullable(),
});
const startFocusSchema = z.object({
  taskId: z.string().uuid(),
  preset: z.enum(["just_start", "classic", "deep", "custom"]),
  customMinutes: z.number().int().min(1).max(180).nullable(),
}).refine((value) => value.preset !== "custom" || value.customMinutes !== null, { message: "Choose a custom focus time.", path: ["customMinutes"] });
const interruptionSchema = z.string().trim().max(500);
const focusMutationSchema = z.object({ sessionId: z.string().uuid(), expectedVersion: z.number().int().positive() });
const timeBlockSchema = z.object({
  id: z.string().uuid().optional(), expectedVersion: z.number().int().positive().optional(), taskId: z.string().uuid().nullable(),
  title: z.string().trim().min(1).max(180), description: z.string().trim().max(1000),
  localStart: z.string().regex(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:00$/),
  durationMinutes: z.number().int().min(5).max(720), blockType: z.enum(["focus", "admin", "personal", "buffer"]),
  timezone: z.string().min(1).max(100), allowOverlap: z.boolean(),
}).refine((value) => !value.id || value.expectedVersion, { message: "A saved block needs its version." });
const timeBlockMutationSchema = z.object({ id: z.string().uuid(), expectedVersion: z.number().int().positive() });
const timeBlockStatusSchema = z.enum(["planned", "completed", "skipped"]);
const captureSchema = z.string().trim().min(1).max(10000);
const taskSchema = z.object({
  title: z.string().trim().min(1).max(180),
  nextAction: z.string().trim().min(1).max(500),
  estimateMinutes: z.number().int().min(1).max(1440),
  energy: z.enum(["Low", "Medium", "High"]),
  inboxId: z.string().uuid().optional(),
  projectId: z.string().uuid().optional(),
  goalId: z.string().uuid().optional(),
  scheduledFor: z.union([z.iso.date(), z.null()]).optional(),
});
const inboxIdSchema = z.string().uuid();
const gtdContextSchema = z.enum(["office","home","computer","phone","errands","meetings","anywhere"]);
const processInboxGtdSchema = z.object({
  inboxId:z.string().uuid(),expectedVersion:z.number().int().positive(),destination:z.enum(["two_minute","next_action","project","waiting_for","someday","reference","release"]),
  title:z.string().trim().max(180),nextAction:z.string().trim().max(500),context:gtdContextSchema.nullable(),estimateMinutes:z.number().int().min(1).max(1440).nullable(),energy:z.enum(["Low","Medium","High"]).nullable(),
  projectId:z.string().uuid().nullable(),projectTitle:z.string().trim().max(180),desiredOutcome:z.string().trim().max(500),delegatedTo:z.string().trim().max(180),
  followUpOn:z.union([z.iso.date(),z.null()]),reviewOn:z.union([z.iso.date(),z.null()]),referenceBody:z.string().trim().max(10000),
}).superRefine((value,ctx)=>{
  if((value.destination==="next_action"||value.destination==="project")&&!value.nextAction){ctx.addIssue({code:"custom",path:["nextAction"],message:"Name the smallest visible next action."});}
});
const moveGtdTaskSchema=z.object({taskId:z.string().uuid(),expectedVersion:z.number().int().positive(),list:z.enum(["next_action","waiting_for","someday"]),context:gtdContextSchema.nullable(),delegatedTo:z.string().trim().max(180),followUpOn:z.union([z.iso.date(),z.null()]),reviewOn:z.union([z.iso.date(),z.null()]),nextAction:z.string().trim().max(500)});
const rescheduleSchema = z.object({
  id: z.string().uuid(),
  scheduledFor: z.union([z.iso.date(), z.null()]),
});
const reviewSchema = z.object({
  weekStart: z.iso.date(),
  win: z.string().trim().max(1000),
  reflection: z.string().trim().max(2000),
  outcomes: z.array(z.string().trim().min(1).max(180)).min(1).max(3),
  intention: z.string().trim().max(500),
  taskDecisions: z.array(z.object({ taskId: z.string().uuid(), targetDate: z.union([z.iso.date(), z.null()]) })).max(100),
  gtdChecklist:z.object({
    inbox_clarified:z.boolean(),waiting_followed_up:z.boolean(),someday_reviewed:z.boolean(),projects_have_actions:z.boolean(),calendar_reviewed:z.boolean(),
  }).strict(),
});
const outcomeSchema = z.object({
  goalTitle: z.string().trim().min(1).max(180),
  targetValue: z.number().positive().max(999999999999).nullable(),
  unit: z.string().trim().max(40),
  targetDate: z.union([z.iso.date(), z.null()]),
  projectTitle: z.string().trim().max(180),
  desiredOutcome: z.string().trim().max(500),
  milestoneTitle: z.string().trim().max(180),
  milestoneDate: z.union([z.iso.date(), z.null()]),
}).refine((value) => !value.milestoneTitle || Boolean(value.projectTitle), {
  message: "A milestone needs a project.",
  path: ["milestoneTitle"],
});
const milestoneSchema = z.object({ id: z.string().uuid(), completed: z.boolean() });
const routineSchema = z.object({
  title: z.string().trim().min(1).max(180),
  minimumVersion: z.string().trim().max(300),
  cadenceType: z.enum(["daily", "weekdays", "flexible", "weekly"]),
  targetPerWeek: z.number().int().min(1).max(7),
});
const routineLogSchema = z.object({
  id: z.string().uuid(),
  date: z.iso.date(),
  outcome: z.enum(["complete", "minimum", "intentional_skip"]),
  note: z.string().trim().max(500),
});
const learningItemSchema = z.object({
  title: z.string().trim().min(1).max(180),
  itemType: z.enum(["book", "course", "podcast", "article", "video", "other"]),
  creator: z.string().trim().max(180),
  url: z.union([z.url().max(2000), z.literal("")]),
  progressTotal: z.number().positive().max(1000000).nullable(),
});
const learningProgressSchema = z.object({
  id: z.string().uuid(),
  progressValue: z.number().min(0).max(1000000),
  status: z.enum(["saved", "active", "completed", "paused"]),
});
const learningNoteSchema = z.object({ id: z.string().uuid(), body: z.string().trim().min(1).max(5000) });
const reflectionSchema = z.object({
  date: z.iso.date(),
  body: z.string().trim().max(10000),
  moodRating: z.number().int().min(1).max(5).nullable(),
  energyRating: z.number().int().min(1).max(5).nullable(),
  win: z.string().trim().max(1000),
  challenge: z.string().trim().max(1000),
  lesson: z.string().trim().max(1500),
  tomorrow: z.string().trim().max(1500),
  gratitude: z.string().trim().max(1500),
  tags: z.array(z.string().trim().min(1).max(40)).max(12),
  mode: z.enum(["quick", "guided", "free"]),
  expectedVersion: z.number().int().min(0),
});
const deleteReflectionSchema = z.object({ date: z.iso.date(), expectedVersion: z.number().int().positive() });
const currencySchema = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/);
const moneyTransactionSchema = z.object({ date: z.iso.date(), direction: z.enum(["income", "expense"]), amount: z.number().positive().max(999999999999.99), currency: currencySchema, category: z.string().trim().max(80), merchant: z.string().trim().max(180), note: z.string().trim().max(1000), budgetId: z.string().uuid().nullable() });
const moneyBudgetSchema = z.object({ name: z.string().trim().min(1).max(180), category: z.string().trim().min(1).max(80), amount: z.number().positive().max(999999999999.99), currency: currencySchema, periodStart: z.iso.date(), periodEnd: z.iso.date() }).refine((value) => value.periodEnd >= value.periodStart, { message: "Budget end must follow its start.", path: ["periodEnd"] });
const moneySubscriptionSchema = z.object({ name: z.string().trim().min(1).max(180), amount: z.number().positive().max(999999999999.99), currency: currencySchema, cadence: z.enum(["weekly", "monthly", "quarterly", "yearly", "custom"]), nextRenewalOn: z.union([z.iso.date(), z.null()]) });
const healthMetricSchema = z.object({ name: z.string().trim().min(1).max(180), unit: z.string().trim().max(40), valueType: z.enum(["number", "text", "boolean"]) });
const healthEntrySchema = z.object({ metricId: z.string().uuid(), measuredAt: z.iso.datetime({ offset: true }), numericValue: z.number().max(99999999999999).nullable(), textValue: z.string().trim().min(1).max(500).nullable(), booleanValue: z.boolean().nullable(), note: z.string().trim().max(1000) }).refine((value) => [value.numericValue, value.textValue, value.booleanValue].filter((item) => item !== null).length === 1, { message: "Provide exactly one health signal value." });
const workoutSchema = z.object({ performedAt: z.iso.datetime({ offset: true }), activity: z.string().trim().min(1).max(180), durationMinutes: z.number().int().min(1).max(1440).nullable(), effort: z.number().int().min(1).max(10).nullable(), note: z.string().trim().max(1000) });
const shoppingItemSchema = z.object({ name: z.string().trim().min(1).max(180), quantity: z.string().trim().max(80), category: z.string().trim().max(80) });
const shoppingPurchasedSchema = z.object({ id: z.string().uuid(), purchased: z.boolean() });
const recipeSchema = z.object({ title: z.string().trim().min(1).max(180), ingredients: z.array(z.string().trim().min(1).max(300)).max(100), method: z.string().trim().max(10000), sourceUrl: z.union([z.url().max(2000), z.literal("")]) });
const watchItemSchema = z.object({ title: z.string().trim().min(1).max(180), mediaType: z.enum(["film", "series", "documentary", "video", "other"]), progressNote: z.string().trim().max(500) });
const watchStatusSchema = z.object({ id: z.string().uuid(), status: z.enum(["saved", "watching", "completed", "released"]), progressNote: z.string().trim().max(500) });
const searchSchema = z.string().trim().min(2).max(80);

type SearchRow = Record<string, unknown> & { id: string };

export async function searchPlanner(query: string) {
  const parsed = searchSchema.safeParse(query);
  if (!parsed.success) return { ok: true, results: [] as PlannerSearchResult[] };

  try {
    const { supabase, accountId } = await getAuthenticatedPlannerContext();
    const pattern = `%${parsed.data.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;
    const searches: Array<{
      table: string;
      column: string;
      select: string;
      section: string;
      view: SearchDestination;
      title: (row: SearchRow) => string;
      detail: (row: SearchRow) => string;
      active?: { column: string; value: boolean };
      equals?: { column: string; value: string };
      notEquals?: { column: string; value: string };
      notDeleted?: boolean;
      unprocessed?: boolean;
    }> = [
      { table: "tasks", column: "title", select: "id,title,next_action,status,scheduled_for,gtd_list", section: "GTD", view: "gtd", title: (row) => String(row.title), detail: (row) => String(row.next_action || row.gtd_list || "Task"), notDeleted: true },
      { table: "calendar_events", column: "title", select: "id,title,starts_at,block_type,block_status", section: "Time blocks", view: "time-blocks", title: (row) => String(row.title), detail: (row) => `${String(row.block_type || "Block")} · ${String(row.block_status || "planned")}`, notDeleted: true, equals: { column: "source", value: "time_block" }, notEquals: { column: "block_status", value: "released" } },
      { table: "inbox_items", column: "body", select: "id,body,kind,processed_at", section: "Inbox", view: "inbox", title: (row) => String(row.body), detail: (row) => String(row.kind || "Capture"), notDeleted: true, unprocessed: true },
      { table: "notes", column: "title", select: "id,title,body,note_kind", section: "GTD Reference", view: "gtd", title: (row) => String(row.title), detail: (row) => String(row.body || "Reference"), notDeleted: true, equals: { column: "note_kind", value: "reference" } },
      { table: "goals", column: "title", select: "id,title,status,target_date", section: "Outcomes", view: "outcomes", title: (row) => String(row.title), detail: (row) => `Goal · ${String(row.status || "active")}`, notDeleted: true },
      { table: "projects", column: "title", select: "id,title,status,desired_outcome", section: "Outcomes", view: "outcomes", title: (row) => String(row.title), detail: (row) => String(row.desired_outcome || `Project · ${String(row.status || "active")}`), notDeleted: true },
      { table: "project_milestones", column: "title", select: "id,title,target_date,completed_at", section: "Outcomes", view: "outcomes", title: (row) => String(row.title), detail: (row) => row.completed_at ? "Completed milestone" : "Milestone" },
      { table: "habits", column: "title", select: "id,title,minimum_version,active", section: "Routines", view: "routines", title: (row) => String(row.title), detail: (row) => String(row.minimum_version || "Routine"), active: { column: "active", value: true }, notDeleted: true },
      { table: "learning_items", column: "title", select: "id,title,creator,item_type,status", section: "Learning", view: "learning", title: (row) => String(row.title), detail: (row) => [row.creator, row.item_type, row.status].filter(Boolean).join(" · "), notDeleted: true },
      { table: "journal_entries", column: "body", select: "id,body,entry_date,win", section: "Reflection", view: "reflection", title: (row) => String(row.win || row.body || "Reflection"), detail: (row) => `Reflection · ${String(row.entry_date || "")}`, notDeleted: true },
      { table: "budgets", column: "name", select: "id,name,category,currency,amount", section: "Money", view: "money", title: (row) => String(row.name), detail: (row) => `Budget · ${String(row.category || "")}`, notDeleted: true },
      { table: "transactions", column: "merchant", select: "id,merchant,category,direction,amount,currency", section: "Money", view: "money", title: (row) => String(row.merchant || row.category || "Transaction"), detail: (row) => `${String(row.direction || "Transaction")} · ${String(row.amount || "")} ${String(row.currency || "")}`, notDeleted: true },
      { table: "subscriptions", column: "name", select: "id,name,cadence,amount,currency,active", section: "Money", view: "money", title: (row) => String(row.name), detail: (row) => `${String(row.cadence || "Subscription")} · ${String(row.amount || "")} ${String(row.currency || "")}`, active: { column: "active", value: true }, notDeleted: true },
      { table: "health_metrics", column: "name", select: "id,name,unit,value_type,active", section: "Health", view: "health", title: (row) => String(row.name), detail: (row) => `Health metric · ${String(row.unit || row.value_type || "")}`, active: { column: "active", value: true } },
      { table: "workouts", column: "activity", select: "id,activity,performed_at,duration_minutes", section: "Health", view: "health", title: (row) => String(row.activity), detail: (row) => `Activity · ${String(row.duration_minutes || "Open")} min`, notDeleted: true },
      { table: "shopping_items", column: "name", select: "id,name,quantity,category,purchased", section: "Lifestyle", view: "lifestyle", title: (row) => String(row.name), detail: (row) => `Shopping · ${String(row.quantity || row.category || "")}`, notDeleted: true },
      { table: "recipes", column: "title", select: "id,title,favorite", section: "Lifestyle", view: "lifestyle", title: (row) => String(row.title), detail: (row) => row.favorite ? "Favorite recipe" : "Recipe", notDeleted: true },
      { table: "watch_items", column: "title", select: "id,title,media_type,status", section: "Lifestyle", view: "lifestyle", title: (row) => String(row.title), detail: (row) => `${String(row.media_type || "Watch item")} · ${String(row.status || "saved")}`, notDeleted: true },
    ];

    const responses = await Promise.all(searches.map(async (search) => {
      let request = supabase.from(search.table).select(search.select).eq("account_id", accountId).ilike(search.column, pattern).limit(5);
      if (search.notDeleted) request = request.is("deleted_at", null);
      if (search.unprocessed) request = request.is("processed_at", null);
      if (search.active) request = request.eq(search.active.column, search.active.value);
      if (search.equals) request = request.eq(search.equals.column, search.equals.value);
      if (search.notEquals) request = request.neq(search.notEquals.column, search.notEquals.value);
      const { data, error } = await request;
      if (error) return [];
      return ((data || []) as unknown as SearchRow[]).map<PlannerSearchResult>((row) => ({
        id: `${search.table}:${row.id}`,
        title: search.title(row),
        detail: search.detail(row),
        section: search.section,
        view: search.view,
      }));
    }));

    const normalized = parsed.data.toLocaleLowerCase();
    const results = responses.flat().sort((left, right) => {
      const leftTitle = left.title.toLocaleLowerCase();
      const rightTitle = right.title.toLocaleLowerCase();
      const rank = (title: string) => title === normalized ? 0 : title.startsWith(normalized) ? 1 : 2;
      return rank(leftTitle) - rank(rightTitle) || left.title.localeCompare(right.title);
    }).slice(0, 30);

    return { ok: true, results };
  } catch {
    return { ok: false, results: [] as PlannerSearchResult[], message: "Search is temporarily unavailable. Please try again." };
  }
}

export async function savePriorityCompletion(id: string, completed: boolean) {
  const parsed = prioritySchema.safeParse({ id, completed });
  if (!parsed.success) return { ok: false, message: "That priority could not be validated." };

  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.savePriority({ id: parsed.data.id, completed: parsed.data.completed, title: "", nextAction: "", estimateMinutes: 1, energy: "Low" });
    revalidatePath("/app");
    return { ok: true, message: parsed.data.completed ? "Priority completed. Nicely done." : "Priority returned to Today." };
  } catch {
    return { ok: false, message: "The change was not saved. Please try again." };
  }
}

export async function saveTaskDecision(input: unknown) {
  const parsed = taskDecisionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Use 1–10 for impact and effort, or leave a field undecided." };

  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.saveTaskDecision(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Decision cues saved. The recommendation has been refreshed." };
  } catch {
    return { ok: false, message: "The decision cues were not saved. Please try again." };
  }
}

export async function startFocusSession(input: unknown) {
  const parsed = startFocusSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Choose 5, 25, 50, or a custom time from 1–180 minutes." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    const session = await repository.startFocusSession(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Focus session started. The task stays open until you choose to complete it.", session };
  } catch {
    return { ok: false, message: "Focus could not start. Check whether another session is already active." };
  }
}

export async function pauseFocusSession(input: unknown) { return updateFocusSession("pause", input); }
export async function resumeFocusSession(input: unknown) { return updateFocusSession("resume", input); }
export async function finishFocusSession(input: unknown) { return updateFocusSession("finish", input); }

export async function interruptFocusSession(input: unknown, note: string) {
  const mutation = focusMutationSchema.safeParse(input);
  const parsed = interruptionSchema.safeParse(note);
  if (!mutation.success || !parsed.success) return { ok: false, message: "That focus session changed. Refresh before trying again." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    const session = await repository.interruptFocusSession({ ...mutation.data, note: parsed.data });
    revalidatePath("/app");
    return { ok: true, message: "Stopped for now. Returning later still counts.", session };
  } catch {
    return { ok: false, stale: true, message: "This session changed in another tab. Refresh to see its current state." };
  }
}

export async function reconcileFocusSession(input: unknown) {
  const parsed = focusMutationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That focus session could not be checked." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    const session = await repository.reconcileFocusSession(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: session.status === "completed" ? "Focus block complete. Choose what happens next." : "Focus time is still running.", session };
  } catch {
    return { ok: false, stale: true, message: "The timer could not be confirmed. Refresh to recover its current state." };
  }
}

async function updateFocusSession(action: "pause" | "resume" | "finish", input: unknown) {
  const parsed = focusMutationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That focus session changed. Refresh before trying again." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    const session = action === "pause" ? await repository.pauseFocusSession(parsed.data) : action === "resume" ? await repository.resumeFocusSession(parsed.data) : await repository.finishFocusSession(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: action === "pause" ? "Focus paused. Your remaining time is safe." : action === "resume" ? "Focus resumed from where you left off." : "Focus block finished. Your task is still yours to complete separately.", session };
  } catch {
    return { ok: false, stale: true, message: "This session changed in another tab. Refresh to see its current state." };
  }
}

export async function createTimeBlock(input: unknown) { return saveTimeBlock(input, false); }
export async function updateTimeBlock(input: unknown) { return saveTimeBlock(input, true); }

async function saveTimeBlock(input: unknown, updating: boolean) {
  const parsed = timeBlockSchema.safeParse(input);
  if (!parsed.success || (updating && (!parsed.data.id || !parsed.data.expectedVersion))) return { ok: false, message: "Check the block title, time, and duration." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    const block = updating
      ? await repository.updateTimeBlock({ ...parsed.data, id: parsed.data.id!, expectedVersion: parsed.data.expectedVersion! })
      : await repository.createTimeBlock(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: updating ? "Time block moved. Your task remains separate." : "Time protected. You can still adjust it later.", block };
  } catch (error) {
    const conflict = error instanceof Error && error.message.includes("overlaps another commitment");
    const stale = error instanceof Error && error.message.includes("another tab");
    return { ok: false, conflict, stale, message: conflict ? "That time overlaps another commitment. Keep both only if that is intentional." : stale ? "This block changed in another tab. Refresh before trying again." : "The time block was not saved. Check the timezone and try again." };
  }
}

export async function setTimeBlockStatus(input: unknown, status: unknown) {
  const mutation = timeBlockMutationSchema.safeParse(input); const nextStatus = timeBlockStatusSchema.safeParse(status);
  if (!mutation.success || !nextStatus.success) return { ok: false, message: "That block could not be updated." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    const block = await repository.setTimeBlockStatus({ ...mutation.data, status: nextStatus.data });
    revalidatePath("/app");
    return { ok: true, message: nextStatus.data === "completed" ? "Block complete. The linked task is still under your control." : nextStatus.data === "skipped" ? "Block skipped without judgment. You can make a fresh plan." : "Block returned to the plan.", block };
  } catch { return { ok: false, stale: true, message: "This block changed in another tab. Refresh to see its current state." }; }
}

export async function releaseTimeBlock(input: unknown) {
  const parsed = timeBlockMutationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That block could not be released." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    const block = await repository.releaseTimeBlock(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Time released. The block remains in your private history and export.", block };
  } catch { return { ok: false, stale: true, message: "This block changed in another tab. Refresh to see its current state." }; }
}

export async function captureInboxItem(text: string) {
  const parsed = captureSchema.safeParse(text);
  if (!parsed.success) return { ok: false, message: "Write between 1 and 10,000 characters." };

  try {
    const { repository } = await getAuthenticatedPlannerContext();
    const item = await repository.capture(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Captured safely. You can decide what it means later.", item };
  } catch {
    return { ok: false, message: "The capture was not saved. Please try again." };
  }
}

export async function saveTodayTask(input: unknown) {
  const parsed = taskSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the task details and try again." };

  try {
    const { repository } = await getAuthenticatedPlannerContext();
    const task = parsed.data.inboxId
      ? await repository.processInboxToToday({ ...parsed.data, inboxId: parsed.data.inboxId })
      : await repository.createTodayTask(parsed.data);
    revalidatePath("/app");
    return {
      ok: true,
      message: parsed.data.inboxId
        ? (parsed.data.scheduledFor ? "Scheduled from Inbox." : "Moved from Inbox to Today.")
        : "Added to Today.",
      task,
      inboxId: parsed.data.inboxId,
    };
  } catch {
    return { ok: false, message: "The task was not saved. Please try again." };
  }
}

export async function dismissInboxItem(id: string) {
  const parsed = inboxIdSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: "That inbox item could not be validated." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.dismissInboxItem(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Removed from the Inbox." };
  } catch {
    return { ok: false, message: "The inbox item was not changed. Please try again." };
  }
}

export async function processInboxGtd(input: unknown) {
  const parsed=processInboxGtdSchema.safeParse(input);
  if(!parsed.success) return {ok:false,message:"Check this decision and try again."};
  try { const {repository}=await getAuthenticatedPlannerContext(); const recordId=await repository.processInboxGtd(parsed.data); revalidatePath("/app"); return {ok:true,message:parsed.data.destination==="release"?"Released. You do not need to carry it.":parsed.data.destination==="two_minute"?"Done and cleared in under two minutes.":"Clarified and placed where it belongs.",recordId}; }
  catch(error){ return {ok:false,message:error instanceof Error?error.message:"Nothing changed. Please try again."}; }
}

export async function moveGtdTask(input:unknown){
  const parsed=moveGtdTaskSchema.safeParse(input); if(!parsed.success) return {ok:false,message:"Check the list details."};
  try{const {repository}=await getAuthenticatedPlannerContext();await repository.setTaskGtdList(parsed.data);revalidatePath("/app");return {ok:true,message:"Moved. Your lists are up to date."};}
  catch(error){return {ok:false,message:error instanceof Error?error.message:"The task was not moved."};}
}

export async function rescheduleWeekTask(input: unknown) {
  const parsed = rescheduleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That schedule change could not be validated." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.rescheduleTask(parsed.data.id, parsed.data.scheduledFor);
    revalidatePath("/app");
    return { ok: true, message: parsed.data.scheduledFor ? "Task moved. Your week has been adjusted." : "Task returned to the backlog." };
  } catch {
    return { ok: false, message: "The task was not moved. Please try again." };
  }
}

export async function completeWeeklyReview(input: unknown) {
  const parsed = reviewSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the review details and choose at least one outcome." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    const reviewId = await repository.completeWeeklyReview(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Weekly review complete. Your next week has a clear starting point.", reviewId };
  } catch {
    return { ok: false, message: "The review was not saved. Nothing was changed—please try again." };
  }
}

export async function createOutcome(input: unknown) {
  const parsed = outcomeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the outcome details and try again." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.createOutcome(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Outcome created. Now give it one visible next action." };
  } catch {
    return { ok: false, message: "The outcome was not saved. Nothing was changed—please try again." };
  }
}

export async function saveMilestoneCompletion(id: string, completed: boolean) {
  const parsed = milestoneSchema.safeParse({ id, completed });
  if (!parsed.success) return { ok: false, message: "That milestone could not be validated." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.setMilestoneCompletion(parsed.data.id, parsed.data.completed);
    revalidatePath("/app");
    return { ok: true, message: parsed.data.completed ? "Milestone reached. Progress made visible." : "Milestone reopened." };
  } catch {
    return { ok: false, message: "The milestone was not changed. Please try again." };
  }
}

export async function createRoutine(input: unknown) {
  const parsed = routineSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the routine details and try again." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.createRoutine(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Routine created. The minimum version counts." };
  } catch {
    return { ok: false, message: "The routine was not saved. Nothing was changed—please try again." };
  }
}

export async function saveRoutineLog(input: unknown) {
  const parsed = routineLogSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That routine check-in could not be validated." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.logRoutine(parsed.data.id, parsed.data.date, parsed.data.outcome, parsed.data.note);
    revalidatePath("/app");
    const messages = {
      complete: "Full version recorded.",
      minimum: "Minimum version recorded—it counts.",
      intentional_skip: "Intentional rest recorded. Resume when you are ready.",
    };
    return { ok: true, message: messages[parsed.data.outcome] };
  } catch {
    return { ok: false, message: "The check-in was not saved. Please try again." };
  }
}

export async function createLearningItem(input: unknown) {
  const parsed = learningItemSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the learning item details and try again." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.createLearningItem(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Saved to your learning shelf. Start it when you have room." };
  } catch {
    return { ok: false, message: "The learning item was not saved. Please try again." };
  }
}

export async function saveLearningProgress(input: unknown) {
  const parsed = learningProgressSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That progress update could not be validated." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.updateLearningProgress(parsed.data.id, parsed.data.progressValue, parsed.data.status);
    revalidatePath("/app");
    return { ok: true, message: parsed.data.status === "completed" ? "Completed—and the useful part is what stays with you." : "Progress saved. You know where to continue." };
  } catch {
    return { ok: false, message: "Learning progress was not saved. Please try again." };
  }
}

export async function saveLearningNote(input: unknown) {
  const parsed = learningNoteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Write one takeaway before saving." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.addLearningNote(parsed.data.id, parsed.data.body);
    revalidatePath("/app");
    return { ok: true, message: "Takeaway saved. One useful idea is enough." };
  } catch {
    return { ok: false, message: "The takeaway was not saved. Please try again." };
  }
}

export async function saveDailyReflection(input: unknown) {
  const parsed = reflectionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the reflection and try again." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    const saved = await repository.saveReflection(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Journal saved.", saved };
  } catch (error) {
    if (error instanceof JournalConflictError) return { ok: false, conflict: true, message: "This entry changed in another tab. Refresh before continuing so nothing is overwritten." };
    return { ok: false, message: "The reflection was not saved. Please try again." };
  }
}

export async function deleteDailyReflection(input: unknown) {
  const parsed = deleteReflectionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "The journal entry could not be deleted." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.deleteReflection(parsed.data.date, parsed.data.expectedVersion);
    revalidatePath("/app");
    return { ok: true, message: "Today’s journal entry was deleted." };
  } catch (error) {
    if (error instanceof JournalConflictError) return { ok: false, conflict: true, message: "This entry changed in another tab. Refresh before deleting it." };
    return { ok: false, message: "The journal entry could not be deleted. Please try again." };
  }
}

export async function createMoneyTransaction(input: unknown) {
  const parsed = moneyTransactionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the transaction details and try again." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.createMoneyTransaction(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: parsed.data.direction === "income" ? "Income recorded." : "Expense recorded. Your monthly picture is updated." };
  } catch {
    return { ok: false, message: "The transaction was not saved. Please try again." };
  }
}

export async function createMoneyBudget(input: unknown) {
  const parsed = moneyBudgetSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the budget details and try again." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.createMoneyBudget(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Category guardrail created. It can guide you without judging you." };
  } catch {
    return { ok: false, message: "The budget was not saved. Please try again." };
  }
}

export async function createMoneySubscription(input: unknown) {
  const parsed = moneySubscriptionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the recurring commitment and try again." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.createMoneySubscription(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Recurring commitment added. The next renewal is now visible." };
  } catch {
    return { ok: false, message: "The recurring commitment was not saved. Please try again." };
  }
}

export async function createHealthMetric(input: unknown) {
  const parsed = healthMetricSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the health signal details and try again." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.createHealthMetric(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Health signal created. Log it only when it is useful." };
  } catch {
    return { ok: false, message: "The health signal was not created. Please try again." };
  }
}

export async function logHealthMetric(input: unknown) {
  const parsed = healthEntrySchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the signal value and try again." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.logHealthMetric(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Health signal recorded. One observation is enough." };
  } catch {
    return { ok: false, message: "The health signal was not saved. Please try again." };
  }
}

export async function logWorkout(input: unknown) {
  const parsed = workoutSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the activity details and try again." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.logWorkout(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Movement recorded. Gentle activity still counts." };
  } catch {
    return { ok: false, message: "The activity was not saved. Please try again." };
  }
}

export async function createShoppingItem(input: unknown) {
  const parsed = shoppingItemSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the shopping item and try again." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.createShoppingItem(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Added to the shopping list. No need to remember it now." };
  } catch {
    return { ok: false, message: "The shopping item was not saved. Please try again." };
  }
}

export async function setShoppingPurchased(id: string, purchased: boolean) {
  const parsed = shoppingPurchasedSchema.safeParse({ id, purchased });
  if (!parsed.success) return { ok: false, message: "That shopping item could not be validated." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.setShoppingPurchased(parsed.data.id, parsed.data.purchased);
    revalidatePath("/app");
    return { ok: true, message: purchased ? "Picked up and checked off." : "Returned to the shopping list." };
  } catch {
    return { ok: false, message: "The shopping item was not updated. Please try again." };
  }
}

export async function createRecipe(input: unknown) {
  const parsed = recipeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the recipe details and try again." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.createRecipe(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Recipe saved for when it sounds good." };
  } catch {
    return { ok: false, message: "The recipe was not saved. Please try again." };
  }
}

export async function createWatchItem(input: unknown) {
  const parsed = watchItemSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the watchlist item and try again." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.createWatchItem(parsed.data);
    revalidatePath("/app");
    return { ok: true, message: "Saved for later—without turning it into an obligation." };
  } catch {
    return { ok: false, message: "The watchlist item was not saved. Please try again." };
  }
}

export async function updateWatchStatus(input: unknown) {
  const parsed = watchStatusSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That watchlist update could not be validated." };
  try {
    const { repository } = await getAuthenticatedPlannerContext();
    await repository.updateWatchStatus(parsed.data.id, parsed.data.status, parsed.data.progressNote);
    revalidatePath("/app");
    return { ok: true, message: parsed.data.status === "completed" ? "Finished and filed away." : parsed.data.status === "watching" ? "Now watching. Continue whenever you feel like it." : "Saved for later." };
  } catch {
    return { ok: false, message: "The watchlist was not updated. Please try again." };
  }
}
