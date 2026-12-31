import type { SupabaseClient } from "@supabase/supabase-js";
import type { CompleteReviewInput, CreateHealthMetricInput, CreateLearningItemInput, CreateMoneyBudgetInput, CreateMoneySubscriptionInput, CreateMoneyTransactionInput, CreateOutcomeInput, CreateRecipeInput, CreateRoutineInput, CreateShoppingItemInput, CreateTaskInput, CreateWatchItemInput, HealthMetric, HealthMetricEntry, HealthMetricValueType, InboxItem, LearningItem, LearningStatus, LogHealthMetricInput, LogWorkoutInput, MoneyBudget, MoneySubscription, MoneyTransaction, OutcomeGoal, OutcomeMilestone, OutcomeProject, PlannerRepository, PlannerSnapshot, Priority, RecipeItem, ReflectionEntry, Routine, RoutineDay, RoutineOutcome, SavedReflection, SaveReflectionInput, ScheduleItem, ShoppingItem, WatchItem, WatchStatus, WeekDay, WeekTask, WorkoutEntry } from "@/domain/planner";
import { buildPrioritizationSnapshot, type PrioritizationTask, type SaveTaskDecisionInput } from "@/domain/prioritization";
import { focusPresetLabel, resolveFocusDuration, type FocusMutationInput, type FocusSession, type StartFocusInput } from "@/domain/focus-session";
import type { SaveTimeBlockInput, TimeBlock, TimeBlockMutationInput, TimeBlockStatus } from "@/domain/time-blocking";
import { deduplicatedScheduledMinutes, isWithinLoadedWeek } from "@/domain/time-blocking";
import type { GtdList, GtdSnapshot, GtdTask, ProcessInboxGtdInput } from "@/domain/gtd";
import { projectNeedsNextAction } from "@/domain/gtd";
import { JournalConflictError } from "@/domain/journal";

type ProfileContext = {
  accountId: string;
  userName: string;
  timezone: string;
  locale: string;
};

type TaskRow = {
  id: string;
  title: string;
  next_action: string | null;
  estimate_minutes: number | null;
  energy_level: "low" | "medium" | "high" | null;
  status: string;
  scheduled_for: string | null;
  due_at?: string | null;
  created_at?: string;
  project_id?: string | null;
  gtd_list?: GtdList;
  context?: GtdTask["context"];
  delegated_to?: string | null;
  follow_up_on?: string | null;
  review_on?: string | null;
  version?: number;
};

type TaskDecisionRow = {
  task_id: string;
  urgent: boolean | null;
  important: boolean | null;
  impact: number | null;
  effort: number | null;
};

type FocusSessionRow = {
  id: string; task_id: string | null; task_title: string; label: string; planned_seconds: number;
  remaining_seconds: number; focused_seconds: number; status: FocusSession["status"]; end_reason: FocusSession["endReason"]; version: number;
  started_at: string; ends_at: string | null; paused_at: string | null; last_resumed_at: string | null; completed_at: string | null; interruption_count: number;
};

type EventRow = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  source?: string;
  task_id?: string | null;
  description?: string | null;
  block_type?: TimeBlock["blockType"] | null;
  block_status?: TimeBlock["status"] | null;
  timezone?: string | null;
  version?: number;
};

type InboxRow = {
  id: string;
  body: string;
  kind: string;
  source?: string | null;
  source_label?: string | null;
  created_at: string;
  version: number;
};

type ReferenceRow = { id: string; title: string; body: string; updated_at: string };

type GoalRow = {
  id: string;
  title: string;
  current_value: number | string | null;
  target_value: number | string | null;
  unit: string | null;
  target_date: string | null;
};

type ProjectRow = {
  id: string;
  goal_id: string | null;
  title: string;
  desired_outcome: string | null;
  target_date: string | null;
  status:string;
};

type MilestoneRow = {
  id: string;
  project_id: string;
  title: string;
  target_date: string | null;
  completed_at: string | null;
};

type OutcomeTaskRow = {
  project_id: string | null;
  status: string;
};

type HabitRow = {
  id: string;
  title: string;
  minimum_version: string | null;
  cadence: unknown;
};

type HabitLogRow = {
  habit_id: string;
  logged_on: string;
  outcome: RoutineOutcome;
};

type LearningItemRow = {
  id: string;
  title: string;
  item_type: LearningItem["itemType"];
  creator: string | null;
  url: string | null;
  status: LearningStatus | "released";
  progress_value: number | string | null;
  progress_total: number | string | null;
  notes: { count: number }[] | null;
};

type ReflectionRow = {
  id: string;
  entry_date: string;
  body: string | null;
  mood_rating: number | null;
  energy_rating: number | null;
  win: string | null;
  challenge: string | null;
  lesson: string | null;
  tomorrow: string | null;
  gratitude: string | null;
  tags: string[] | null;
  mode: ReflectionEntry["mode"];
  version: number | string;
  updated_at: string;
};

type BudgetRow = { id: string; name: string; category: string; amount: number | string; currency: string };
type TransactionRow = { id: string; budget_id: string | null; occurred_on: string; direction: "income" | "expense"; amount: number | string; currency: string; category: string | null; merchant: string | null; note: string | null };
type SubscriptionRow = { id: string; name: string; amount: number | string; currency: string; cadence: MoneySubscription["cadence"]; next_renewal_on: string | null };
type HealthMetricRow = { id: string; name: string; unit: string | null; value_type: HealthMetricValueType };
type HealthMetricEntryRow = { id: string; metric_id: string; measured_at: string; numeric_value: number | string | null; text_value: string | null; boolean_value: boolean | null; note: string | null };
type WorkoutRow = { id: string; performed_at: string; activity: string; duration_minutes: number | null; effort: number | null; note: string | null };
type ShoppingRow = { id: string; name: string; quantity: string | null; category: string | null; purchased: boolean };
type RecipeRow = { id: string; title: string; ingredients: unknown; method: string | null; source_url: string | null; favorite: boolean };
type WatchRow = { id: string; title: string; media_type: WatchItem["mediaType"]; status: WatchStatus; progress_note: string | null };

export class SupabasePlannerRepository implements PlannerRepository {
  constructor(
    private readonly supabase: SupabaseClient,
    private readonly profile: ProfileContext,
  ) {}

  async getToday(): Promise<PlannerSnapshot> {
    const today = dateKey(new Date(), this.profile.timezone);
    const { startIso, endIso } = zonedDayBounds(today, this.profile.timezone);
    const weekStart = startOfWeekKey(today, 1);
    const provisionalWeekEnd = addDays(weekStart, 6);
    const { error: reconcileError } = await this.supabase.rpc("reconcile_focus_session");
    if (reconcileError) throw new Error("Focus session could not be reconciled.");

    const [tasksResult, eventsResult, initialInboxResult, preferencesResult, dueResult, overdueResult, decisionTasksResult, focusSessionsResult] = await Promise.all([
      this.supabase
        .from("tasks")
        .select("id,title,next_action,estimate_minutes,energy_level,status,scheduled_for,due_at,created_at")
        .eq("account_id", this.profile.accountId)
        .eq("gtd_list", "next_action")
        .eq("scheduled_for", today)
        .is("deleted_at", null)
        .in("status", ["open", "in_progress", "completed"])
        .order("priority_rank", { ascending: true, nullsFirst: false })
        .limit(3),
      this.supabase
        .from("calendar_events")
        .select("id,task_id,title,starts_at,ends_at,all_day,source,block_status")
        .eq("account_id", this.profile.accountId)
        .is("deleted_at", null)
        .gt("ends_at", startIso)
        .lt("starts_at", endIso)
        .order("starts_at", { ascending: true })
        .limit(100),
      this.supabase
        .from("inbox_items")
        .select("id,body,kind,source,source_label,created_at,version", { count: "exact" })
        .eq("account_id", this.profile.accountId)
        .is("processed_at", null)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(25),
      this.supabase
        .from("preferences")
        .select("daily_capacity_minutes,week_starts_on,guided_mode,reduced_motion")
        .eq("account_id", this.profile.accountId)
        .single(),
      this.supabase
        .from("tasks")
        .select("id", { count: "exact", head: true })
        .eq("account_id", this.profile.accountId)
        .eq("gtd_list", "next_action")
        .is("deleted_at", null)
        .in("status", ["open", "in_progress"])
        .gte("due_at", startIso)
        .lt("due_at", endIso),
      this.supabase
        .from("tasks")
        .select("id", { count: "exact", head: true })
        .eq("account_id", this.profile.accountId)
        .eq("gtd_list", "next_action")
        .is("deleted_at", null)
        .in("status", ["open", "in_progress"])
        .lt("due_at", startIso),
      this.supabase
        .from("tasks")
        .select("id,title,next_action,estimate_minutes,energy_level,status,scheduled_for,due_at,created_at")
        .eq("account_id", this.profile.accountId)
        .eq("gtd_list", "next_action")
        .is("deleted_at", null)
        .in("status", ["open", "in_progress"])
        .order("updated_at", { ascending: false })
        .limit(200),
      this.supabase
        .from("focus_sessions")
        .select("id,task_id,task_title,label,planned_seconds,remaining_seconds,focused_seconds,status,end_reason,version,started_at,ends_at,paused_at,last_resumed_at,completed_at,interruption_count")
        .eq("account_id", this.profile.accountId)
        .order("started_at", { ascending: false })
        .limit(20),
    ]);

    // Keep /app working cleanly during the window before migration 022 adds inbox_items.source_label.
    const inboxMissingSourceLabel = initialInboxResult.error?.code === "42703" || Boolean(initialInboxResult.error?.message?.includes("source_label"));
    const inboxResult = inboxMissingSourceLabel
      ? await this.supabase
          .from("inbox_items")
          .select("id,body,kind,source,created_at,version", { count: "exact" })
          .eq("account_id", this.profile.accountId)
          .is("processed_at", null)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(25)
      : initialInboxResult;

    const firstError = [tasksResult, eventsResult, inboxResult, preferencesResult, dueResult, overdueResult, decisionTasksResult, focusSessionsResult].find((result) => result.error)?.error;
    if (firstError) throw new Error("Planner data could not be loaded.");

    const decisionTaskRows = (decisionTasksResult.data ?? []) as TaskRow[];
    const decisionTaskIds = decisionTaskRows.map((task) => task.id);
    const decisionProfiles = new Map<string, TaskDecisionRow>();
    if (decisionTaskIds.length > 0) {
      const decisionProfilesResult = await this.supabase
        .from("task_decision_profiles")
        .select("task_id,urgent,important,impact,effort")
        .eq("account_id", this.profile.accountId)
        .in("task_id", decisionTaskIds)
        .limit(200);
      if (decisionProfilesResult.error) throw new Error("Planner data could not be loaded.");
      for (const profile of (decisionProfilesResult.data ?? []) as TaskDecisionRow[]) decisionProfiles.set(profile.task_id, profile);
    }

    const capacityMinutes = Number(preferencesResult.data?.daily_capacity_minutes ?? 360);
    const weekStartsOn = Number(preferencesResult.data?.week_starts_on ?? 1);
    const actualWeekStart = weekStartsOn === 1 ? weekStart : startOfWeekKey(today, weekStartsOn);
    const actualWeekEnd = weekStartsOn === 1 ? provisionalWeekEnd : addDays(actualWeekStart, 6);
    const monthStart = `${today.slice(0, 7)}-01`;
    const [weekTasksResult, backlogResult, reviewResult, goalsResult, projectsResult, milestonesResult, outcomeTasksResult, habitsResult, habitLogsResult, learningResult, reflectionResult, budgetsResult, transactionsResult, subscriptionsResult, healthMetricsResult, healthEntriesResult, workoutsResult, shoppingResult, recipesResult, watchResult] = await Promise.all([
      this.supabase
        .from("tasks")
        .select("id,title,next_action,estimate_minutes,energy_level,status,scheduled_for")
        .eq("account_id", this.profile.accountId)
        .eq("gtd_list", "next_action")
        .is("deleted_at", null)
        .in("status", ["open", "in_progress", "completed"])
        .gte("scheduled_for", actualWeekStart)
        .lte("scheduled_for", actualWeekEnd)
        .order("scheduled_for", { ascending: true })
        .order("priority_rank", { ascending: true, nullsFirst: false })
        .limit(100),
      this.supabase
        .from("tasks")
        .select("id,title,next_action,estimate_minutes,energy_level,status,scheduled_for")
        .eq("account_id", this.profile.accountId)
        .eq("gtd_list", "next_action")
        .is("deleted_at", null)
        .is("scheduled_for", null)
        .in("status", ["open", "in_progress"])
        .order("created_at", { ascending: false })
        .limit(30),
      this.supabase
        .from("weekly_reviews")
        .select("status,weekly_intention")
        .eq("account_id", this.profile.accountId)
        .eq("week_start", actualWeekStart)
        .maybeSingle(),
      this.supabase
        .from("goals")
        .select("id,title,current_value,target_value,unit,target_date")
        .eq("account_id", this.profile.accountId)
        .is("deleted_at", null)
        .in("status", ["planned", "active"])
        .order("target_date", { ascending: true, nullsFirst: false })
        .limit(30),
      this.supabase
        .from("projects")
        .select("id,goal_id,title,desired_outcome,target_date,status",{count:"exact"})
        .eq("account_id", this.profile.accountId)
        .is("deleted_at", null)
        .in("status", ["planned", "active"])
        .order("target_date", { ascending: true, nullsFirst: false })
        .limit(60),
      this.supabase
        .from("project_milestones")
        .select("id,project_id,title,target_date,completed_at")
        .eq("account_id", this.profile.accountId)
        .order("target_date", { ascending: true, nullsFirst: false })
        .limit(200),
      this.supabase
        .from("tasks")
        .select("project_id,status")
        .eq("account_id", this.profile.accountId)
        .is("deleted_at", null)
        .not("project_id", "is", null)
        .in("status", ["open", "in_progress", "completed"])
        .limit(500),
      this.supabase
        .from("habits")
        .select("id,title,minimum_version,cadence")
        .eq("account_id", this.profile.accountId)
        .eq("active", true)
        .is("deleted_at", null)
        .order("created_at", { ascending: true })
        .limit(50),
      this.supabase
        .from("habit_logs")
        .select("habit_id,logged_on,outcome")
        .eq("account_id", this.profile.accountId)
        .gte("logged_on", actualWeekStart)
        .lte("logged_on", actualWeekEnd)
        .order("logged_on", { ascending: true })
        .limit(350),
      this.supabase
        .from("learning_items")
        .select("id,title,item_type,creator,url,status,progress_value,progress_total,notes(count)")
        .eq("account_id", this.profile.accountId)
        .is("deleted_at", null)
        .in("status", ["saved", "active", "completed", "paused"])
        .order("updated_at", { ascending: false })
        .limit(100),
      this.supabase
        .from("journal_entries")
        .select("id,entry_date,body,mood_rating,energy_rating,win,challenge,lesson,tomorrow,gratitude,tags,mode,version,updated_at", { count: "exact" })
        .eq("account_id", this.profile.accountId)
        .is("deleted_at", null)
        .lte("entry_date", today)
        .order("entry_date", { ascending: false })
        .limit(180),
      this.supabase
        .from("budgets")
        .select("id,name,category,amount,currency")
        .eq("account_id", this.profile.accountId)
        .is("deleted_at", null)
        .lte("period_start", today)
        .gte("period_end", today)
        .order("created_at", { ascending: true })
        .limit(50),
      this.supabase
        .from("transactions")
        .select("id,budget_id,occurred_on,direction,amount,currency,category,merchant,note")
        .eq("account_id", this.profile.accountId)
        .is("deleted_at", null)
        .gte("occurred_on", monthStart)
        .lte("occurred_on", today)
        .order("occurred_on", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(200),
      this.supabase
        .from("subscriptions")
        .select("id,name,amount,currency,cadence,next_renewal_on")
        .eq("account_id", this.profile.accountId)
        .eq("active", true)
        .is("deleted_at", null)
        .order("next_renewal_on", { ascending: true, nullsFirst: false })
        .limit(50),
      this.supabase
        .from("health_metrics")
        .select("id,name,unit,value_type")
        .eq("account_id", this.profile.accountId)
        .eq("active", true)
        .order("created_at", { ascending: true })
        .limit(30),
      this.supabase
        .from("health_metric_entries")
        .select("id,metric_id,measured_at,numeric_value,text_value,boolean_value,note")
        .eq("account_id", this.profile.accountId)
        .is("deleted_at", null)
        .order("measured_at", { ascending: false })
        .limit(300),
      this.supabase
        .from("workouts")
        .select("id,performed_at,activity,duration_minutes,effort,note")
        .eq("account_id", this.profile.accountId)
        .is("deleted_at", null)
        .gte("performed_at", `${monthStart}T00:00:00Z`)
        .order("performed_at", { ascending: false })
        .limit(100),
      this.supabase
        .from("shopping_items")
        .select("id,name,quantity,category,purchased")
        .eq("account_id", this.profile.accountId)
        .is("deleted_at", null)
        .order("purchased", { ascending: true })
        .order("created_at", { ascending: false })
        .limit(100),
      this.supabase
        .from("recipes")
        .select("id,title,ingredients,method,source_url,favorite")
        .eq("account_id", this.profile.accountId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("favorite", { ascending: false })
        .order("updated_at", { ascending: false })
        .limit(50),
      this.supabase
        .from("watch_items")
        .select("id,title,media_type,status,progress_note")
        .eq("account_id", this.profile.accountId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .in("status", ["saved", "watching", "completed", "released"])
        .order("updated_at", { ascending: false })
        .limit(100),
    ]);
    if (weekTasksResult.error || backlogResult.error || reviewResult.error) throw new Error("Week plan could not be loaded.");
    if (goalsResult.error || projectsResult.error || milestonesResult.error || outcomeTasksResult.error) throw new Error("Outcomes could not be loaded.");
    if (habitsResult.error || habitLogsResult.error) throw new Error("Routines could not be loaded.");
    if (learningResult.error) throw new Error("Learning library could not be loaded.");
    if (reflectionResult.error) throw new Error("Reflections could not be loaded.");
    if (budgetsResult.error || transactionsResult.error || subscriptionsResult.error) throw new Error("Money overview could not be loaded.");
    if (healthMetricsResult.error || healthEntriesResult.error || workoutsResult.error) throw new Error("Health overview could not be loaded.");
    if (shoppingResult.error || recipesResult.error || watchResult.error) throw new Error("Lifestyle overview could not be loaded.");
    const weekBounds = zonedDayBounds(actualWeekStart, this.profile.timezone);
    const weekEndBounds = zonedDayBounds(addDays(actualWeekEnd, 1), this.profile.timezone);
    const timeBlocksResult = await this.supabase
      .from("calendar_events")
      .select("id,task_id,title,description,starts_at,ends_at,all_day,block_type,block_status,timezone,version")
      .eq("account_id", this.profile.accountId)
      .eq("source", "time_block")
      .is("deleted_at", null)
      .gte("starts_at", weekBounds.startIso)
      .lt("starts_at", weekEndBounds.startIso)
      .order("starts_at", { ascending: true })
      .limit(200);
    if (timeBlocksResult.error) throw new Error("Time blocks could not be loaded.");
    const [gtdTasksResult, referenceResult,projectHealthResult] = await Promise.all([
      this.supabase.from("tasks")
        .select("id,project_id,title,next_action,estimate_minutes,energy_level,gtd_list,context,delegated_to,follow_up_on,review_on,version,status",{count:"exact"})
        .eq("account_id",this.profile.accountId).is("deleted_at",null).in("status",["open","in_progress"])
        .order("updated_at",{ascending:false}).limit(300),
      this.supabase.from("notes").select("id,title,body,updated_at",{count:"exact"})
        .eq("account_id",this.profile.accountId).eq("note_kind","reference").is("deleted_at",null)
        .order("updated_at",{ascending:false}).limit(100),
      this.supabase.rpc("get_gtd_project_health"),
    ]);
    if (gtdTasksResult.error || referenceResult.error || projectHealthResult.error) throw new Error("GTD workspace could not be loaded.");
    const weekTasks = ((weekTasksResult.data ?? []) as TaskRow[]).map(mapWeekTask);
    const backlogTasks = ((backlogResult.data ?? []) as TaskRow[]).map(mapWeekTask);
    const week = buildWeekSnapshot(actualWeekStart, today, weekTasks, backlogTasks, capacityMinutes, this.profile.locale);

    const priorities = ((tasksResult.data ?? []) as TaskRow[]).map(mapPriority);
    const activeEventRows = ((eventsResult.data ?? []) as EventRow[]).filter((event) => event.source !== "time_block" || event.block_status === "planned" || event.block_status === "moved");
    const schedule = activeEventRows.map((event) => mapEvent(event, this.profile.timezone));
    const scheduledMinutes = deduplicatedScheduledMinutes(priorities,activeEventRows.map((event) => ({ taskId:event.task_id,startsAt:event.starts_at,endsAt:event.ends_at })));
    const timeBlockedTaskIds = Array.from(new Set(activeEventRows.flatMap((event) => event.source === "time_block" && event.task_id ? [event.task_id] : [])));
    const outcomes = buildOutcomesSnapshot(
      (goalsResult.data ?? []) as GoalRow[],
      (projectsResult.data ?? []) as ProjectRow[],
      (milestonesResult.data ?? []) as MilestoneRow[],
      (outcomeTasksResult.data ?? []) as OutcomeTaskRow[],
    );
    const routines = buildRoutinesSnapshot(
      actualWeekStart,
      today,
      (habitsResult.data ?? []) as HabitRow[],
      (habitLogsResult.data ?? []) as HabitLogRow[],
      this.profile.locale,
    );
    const learning = buildLearningSnapshot((learningResult.data ?? []) as LearningItemRow[]);
    const reflection = buildReflectionSnapshot(today, (reflectionResult.data ?? []) as ReflectionRow[], (reflectionResult.count ?? 0) > 180);
    const money = buildMoneySnapshot(today, (budgetsResult.data ?? []) as BudgetRow[], (transactionsResult.data ?? []) as TransactionRow[], (subscriptionsResult.data ?? []) as SubscriptionRow[], this.profile.locale);
    const health = buildHealthSnapshot((healthMetricsResult.data ?? []) as HealthMetricRow[], (healthEntriesResult.data ?? []) as HealthMetricEntryRow[], (workoutsResult.data ?? []) as WorkoutRow[]);
    const lifestyle = buildLifestyleSnapshot((shoppingResult.data ?? []) as ShoppingRow[], (recipesResult.data ?? []) as RecipeRow[], (watchResult.data ?? []) as WatchRow[]);
    const prioritizationTasks: PrioritizationTask[] = decisionTaskRows.map((task) => {
      const profile = decisionProfiles.get(task.id);
      return {
        ...mapWeekTask(task),
        urgent: profile?.urgent ?? null,
        important: profile?.important ?? null,
        impact: profile?.impact ?? null,
        effort: profile?.effort ?? null,
        dueAt: task.due_at ?? null,
        createdAt: task.created_at ?? "",
      };
    });
    const focusSessions = ((focusSessionsResult.data ?? []) as FocusSessionRow[]).map(mapFocusSession);
    const gtdTasks = ((gtdTasksResult.data ?? []) as TaskRow[]).map(mapGtdTask);
    const gtdProjectRows = (projectsResult.data ?? []) as ProjectRow[];
    const projectHealth=new Map(((projectHealthResult.data??[]) as Array<{project_id:string;open_next_actions:number|string}>).map((row)=>[row.project_id,Number(row.open_next_actions)]));
    const gtd: GtdSnapshot = {
      inbox: ((inboxResult.data ?? []) as InboxRow[]).map(mapInboxItem),
      nextActions: gtdTasks.filter((task)=>task.list==="next_action"),
      waitingFor: gtdTasks.filter((task)=>task.list==="waiting_for"),
      someday: gtdTasks.filter((task)=>task.list==="someday"),
      projects: gtdProjectRows.map((project)=>{ const openNextActions=projectHealth.get(project.id)??0; return { id:project.id,title:project.title,desiredOutcome:project.desired_outcome??"",openNextActions,needsNextAction:projectNeedsNextAction({status:project.status,openNextActions}) }; }),
      reference: ((referenceResult.data??[]) as ReferenceRow[]).map((note)=>({id:note.id,title:note.title,body:note.body,updatedAt:relativeDate(note.updated_at)})),
      counts:{tasks:gtdTasksResult.count??gtdTasks.length,projects:projectsResult.count??gtdProjectRows.length,reference:referenceResult.count??(referenceResult.data??[]).length},
    };

    return {
      userName: this.profile.userName,
      timezone: this.profile.timezone,
      guidedMode: preferencesResult.data?.guided_mode ?? true,
      reducedMotion: preferencesResult.data?.reduced_motion ?? false,
      dateLabel: new Intl.DateTimeFormat(this.profile.locale || "en", { weekday: "long", day: "numeric", month: "long", timeZone: this.profile.timezone }).format(new Date()),
      priorities,
      schedule,
      inboxItems: ((inboxResult.data ?? []) as InboxRow[]).map(mapInboxItem),
      inboxCount: inboxResult.count ?? 0,
      dueTodayCount: dueResult.count ?? 0,
      overdueCount: overdueResult.count ?? 0,
      scheduledMinutes,
      timeBlockedTaskIds,
      availableMinutes: capacityMinutes,
      week,
      review: {
        weekStart: actualWeekStart,
        nextWeekStart: addDays(actualWeekStart, 7),
        label: week.label,
        completedTasks: weekTasks.filter((task) => task.completed),
        openTasks: [...weekTasks.filter((task) => !task.completed), ...backlogTasks],
        inboxCount: inboxResult.count ?? 0,
        completed: reviewResult.data?.status === "completed",
        intention: reviewResult.data?.weekly_intention ?? "",
      },
      outcomes,
      routines,
      learning,
      reflection,
      money,
      health,
      lifestyle,
      prioritization: buildPrioritizationSnapshot(prioritizationTasks),
      focus: {
        current: focusSessions.find((session) => session.status === "running" || session.status === "paused") ?? null,
        recent: focusSessions.filter((session) => session.status === "completed" || session.status === "interrupted").slice(0, 10),
      },
      timeBlocking: {
        today,
        timezone: this.profile.timezone,
        days: week.days.map((day) => ({ date: day.date, label: day.weekday, dayNumber: day.dayNumber, isToday: day.isToday })),
        blocks: ((timeBlocksResult.data ?? []) as EventRow[]).map(mapTimeBlock),
        capacityMinutes,
      },
      gtd,
    };
  }

  async savePriority(priority: Priority): Promise<void> {
    const { error } = await this.supabase.rpc("set_task_completion", { p_task_id:priority.id,p_completed:priority.completed });
    if (error) throw new Error("Priority could not be saved.");
  }

  async saveTaskDecision(input: SaveTaskDecisionInput): Promise<void> {
    const { error } = await this.supabase
      .from("task_decision_profiles")
      .upsert({
        account_id: this.profile.accountId,
        task_id: input.taskId,
        urgent: input.urgent,
        important: input.important,
        impact: input.impact,
        effort: input.effort,
      }, { onConflict: "account_id,task_id" });
    if (error) throw new Error("Task decision could not be saved.");
  }

  async startFocusSession(input: StartFocusInput): Promise<FocusSession> {
    const seconds = resolveFocusDuration(input.preset, input.customMinutes);
    const { data, error } = await this.supabase.rpc("start_focus_session", { p_task_id: input.taskId, p_duration_seconds: seconds, p_label: focusPresetLabel(input.preset, input.customMinutes) });
    if (error || !data) throw new Error("Focus session could not be started.");
    return mapFocusSession(data as FocusSessionRow);
  }

  async pauseFocusSession(input: FocusMutationInput): Promise<FocusSession> { return this.focusRpc("pause_focus_session", focusMutationArgs(input)); }
  async resumeFocusSession(input: FocusMutationInput): Promise<FocusSession> { return this.focusRpc("resume_focus_session", focusMutationArgs(input)); }
  async finishFocusSession(input: FocusMutationInput): Promise<FocusSession> { return this.focusRpc("finish_focus_session", focusMutationArgs(input)); }
  async interruptFocusSession(input: FocusMutationInput & { note: string }): Promise<FocusSession> { return this.focusRpc("interrupt_focus_session", { ...focusMutationArgs(input), p_note: input.note }); }
  async reconcileFocusSession(input: FocusMutationInput): Promise<FocusSession> { return this.focusRpc("reconcile_focus_session", focusMutationArgs(input)); }

  private async focusRpc(name: string, args?: Record<string, unknown>): Promise<FocusSession> {
    const { data, error } = await this.supabase.rpc(name, args);
    if (error || !data) throw new Error("Focus session could not be updated.");
    return mapFocusSession(data as FocusSessionRow);
  }

  async createTimeBlock(input: SaveTimeBlockInput): Promise<TimeBlock> {
    await this.assertTimeBlockWeek(input.localStart);
    const { data, error } = await this.supabase.rpc("create_time_block", timeBlockArgs(input));
    if (error || !data) throw new Error(error?.message || "Time block could not be created.");
    return mapTimeBlock(data as EventRow);
  }

  async updateTimeBlock(input: SaveTimeBlockInput & { id: string; expectedVersion: number }): Promise<TimeBlock> {
    await this.assertTimeBlockWeek(input.localStart);
    const { data, error } = await this.supabase.rpc("update_time_block", { p_event_id: input.id, p_expected_version: input.expectedVersion, ...timeBlockArgs(input) });
    if (error || !data) throw new Error(error?.message || "Time block could not be updated.");
    return mapTimeBlock(data as EventRow);
  }

  async setTimeBlockStatus(input: TimeBlockMutationInput & { status: Exclude<TimeBlockStatus, "moved" | "released"> }): Promise<TimeBlock> {
    return this.timeBlockMutation("set_time_block_status", input, { p_status: input.status });
  }

  async releaseTimeBlock(input: TimeBlockMutationInput): Promise<TimeBlock> {
    return this.timeBlockMutation("release_time_block", input);
  }

  private async timeBlockMutation(name: string, input: TimeBlockMutationInput, extra: Record<string, unknown> = {}) {
    const { data, error } = await this.supabase.rpc(name, { p_event_id: input.id, p_expected_version: input.expectedVersion, ...extra });
    if (error || !data) throw new Error(error?.message || "Time block could not be updated.");
    return mapTimeBlock(data as EventRow);
  }

  private async assertTimeBlockWeek(localStart: string) {
    const { data, error } = await this.supabase.from("preferences").select("week_starts_on").eq("account_id",this.profile.accountId).single();
    if (error) throw new Error("Planner week could not be checked.");
    const today = dateKey(new Date(),this.profile.timezone);
    const firstDay = startOfWeekKey(today,Number(data?.week_starts_on ?? 1));
    if (!isWithinLoadedWeek(localStart.slice(0,10),firstDay,addDays(firstDay,6))) throw new Error("Choose a day in the currently loaded week");
  }

  async capture(text: string): Promise<InboxItem> {
    const { data, error } = await this.supabase.rpc("capture_inbox_item", { p_body:text });
    if (error || !data) throw new Error("Capture could not be saved.");
    return mapInboxItem(data as InboxRow);
  }

  async createTodayTask(input: CreateTaskInput): Promise<Priority> {
    const { data, error } = await this.supabase.rpc("create_today_task",{
      p_title:input.title,p_next_action:input.nextAction,p_estimate_minutes:input.estimateMinutes,p_energy_level:input.energy.toLowerCase(),
      p_project_id:input.projectId??null,p_goal_id:input.goalId??null,
    });
    if (error || !data) throw new Error("Task could not be created.");
    return mapPriority(data as TaskRow);
  }

  async processInboxToToday(input: CreateTaskInput & { inboxId: string }): Promise<Priority> {
    const { data: item, error: itemError } = await this.supabase.from("inbox_items").select("version").eq("account_id", this.profile.accountId).eq("id", input.inboxId).single();
    if (itemError || !item) throw new Error("Inbox item could not be processed.");
    const { data, error } = await this.supabase.rpc("promote_inbox_item_to_scheduled_task", {
      p_inbox_id: input.inboxId,
      p_expected_version: Number(item.version),
      p_title: input.title,
      p_next_action: input.nextAction || "Choose the smallest visible next action",
      p_estimate_minutes: input.estimateMinutes,
      p_energy_level: input.energy.toLowerCase(),
      p_project_id: input.projectId ?? null,
      p_goal_id: input.goalId ?? null,
      p_scheduled_for: input.scheduledFor ?? null,
    });
    if (error && (error.code === "PGRST202" || error.code === "42883" || error.message?.includes("promote_inbox_item_to_scheduled_task"))) {
      const taskId = await this.processInboxGtd({
        inboxId: input.inboxId,
        expectedVersion: Number(item.version),
        destination: "next_action",
        title: input.title,
        nextAction: input.nextAction,
        context: null,
        estimateMinutes: input.estimateMinutes,
        energy: input.energy,
        projectId: input.projectId ?? null,
        projectTitle: "",
        desiredOutcome: "",
        delegatedTo: "",
        followUpOn: null,
        reviewOn: null,
        referenceBody: "",
      });
      return { id: taskId, title: input.title, nextAction: input.nextAction || "Choose the smallest visible next action", estimateMinutes: input.estimateMinutes, energy: input.energy, completed: false };
    }
    if (error || !data) throw new Error("Inbox item could not be processed.");
    return mapPriority(data as TaskRow);
  }

  async dismissInboxItem(id: string): Promise<void> {
    const {data:item,error}=await this.supabase.from("inbox_items").select("version").eq("account_id",this.profile.accountId).eq("id",id).single();
    if(error||!item) throw new Error("Inbox item could not be dismissed.");
    await this.processInboxGtd({inboxId:id,expectedVersion:Number(item.version),destination:"release",title:"",nextAction:"",context:null,estimateMinutes:null,energy:null,projectId:null,projectTitle:"",desiredOutcome:"",delegatedTo:"",followUpOn:null,reviewOn:null,referenceBody:""});
  }

  async processInboxGtd(input: ProcessInboxGtdInput): Promise<string> {
    const {data,error}=await this.supabase.rpc("process_inbox_gtd",{
      p_inbox_id:input.inboxId,p_expected_version:input.expectedVersion,p_destination:input.destination,p_title:input.title,
      p_next_action:input.nextAction,p_context:input.context,p_estimate_minutes:input.estimateMinutes,p_energy_level:input.energy?.toLowerCase()??null,
      p_project_id:input.projectId,p_project_title:input.projectTitle,p_desired_outcome:input.desiredOutcome,p_delegated_to:input.delegatedTo,
      p_follow_up_on:input.followUpOn,p_review_on:input.reviewOn,p_reference_body:input.referenceBody,
    });
    if(error||typeof data!=="string") throw new Error(error?.message||"Inbox item could not be processed.");
    return data;
  }

  async setTaskGtdList(input: {taskId:string;expectedVersion:number;list:GtdList;context:string|null;delegatedTo:string;followUpOn:string|null;reviewOn:string|null;nextAction:string}) {
    const {error}=await this.supabase.rpc("set_task_gtd_list",{p_task_id:input.taskId,p_expected_version:input.expectedVersion,p_gtd_list:input.list,p_context:input.context,p_delegated_to:input.delegatedTo,p_follow_up_on:input.followUpOn,p_review_on:input.reviewOn,p_next_action:input.nextAction});
    if(error) throw new Error(error.message||"Task could not be moved.");
  }

  async rescheduleTask(id: string, scheduledFor: string | null): Promise<void> {
    const { error } = await this.supabase.rpc("reschedule_task", {
      p_task_id: id,
      p_scheduled_for: scheduledFor,
    });
    if (error) throw new Error("Task could not be rescheduled.");
  }

  async completeWeeklyReview(input: CompleteReviewInput): Promise<string> {
    const { data, error } = await this.supabase.rpc("complete_weekly_review_v2", {
      p_week_start: input.weekStart,
      p_win: input.win,
      p_reflection: input.reflection,
      p_outcomes: input.outcomes,
      p_intention: input.intention,
      p_task_decisions: input.taskDecisions,
      p_gtd_checklist: input.gtdChecklist,
    });
    if (error || typeof data !== "string") throw new Error("Weekly review could not be completed.");
    return data;
  }

  async createOutcome(input: CreateOutcomeInput): Promise<void> {
    const { error } = await this.supabase.rpc("create_outcome", {
      p_goal_title: input.goalTitle,
      p_target_value: input.targetValue,
      p_unit: input.unit,
      p_target_date: input.targetDate,
      p_project_title: input.projectTitle,
      p_desired_outcome: input.desiredOutcome,
      p_milestone_title: input.milestoneTitle,
      p_milestone_date: input.milestoneDate,
    });
    if (error) throw new Error("Outcome could not be created.");
  }

  async setMilestoneCompletion(id: string, completed: boolean): Promise<void> {
    const { error } = await this.supabase.rpc("set_milestone_completion", {
      p_milestone_id: id,
      p_completed: completed,
    });
    if (error) throw new Error("Milestone could not be updated.");
  }

  async createRoutine(input: CreateRoutineInput): Promise<void> {
    const { error } = await this.supabase.rpc("create_routine", {
      p_title: input.title,
      p_minimum_version: input.minimumVersion,
      p_cadence_type: input.cadenceType,
      p_target_per_week: input.targetPerWeek,
    });
    if (error) throw new Error("Routine could not be created.");
  }

  async logRoutine(id: string, date: string, outcome: RoutineOutcome, note: string): Promise<void> {
    const { error } = await this.supabase.rpc("log_routine", {
      p_habit_id: id,
      p_logged_on: date,
      p_outcome: outcome,
      p_note: note,
    });
    if (error) throw new Error("Routine could not be logged.");
  }

  async createLearningItem(input: CreateLearningItemInput): Promise<void> {
    const { error } = await this.supabase.rpc("create_learning_item", {
      p_title: input.title,
      p_item_type: input.itemType,
      p_creator: input.creator,
      p_url: input.url,
      p_progress_total: input.progressTotal,
    });
    if (error) throw new Error("Learning item could not be created.");
  }

  async updateLearningProgress(id: string, progressValue: number, status: LearningStatus): Promise<void> {
    const { error } = await this.supabase.rpc("update_learning_progress", {
      p_learning_item_id: id,
      p_progress_value: progressValue,
      p_status: status,
    });
    if (error) throw new Error("Learning progress could not be updated.");
  }

  async addLearningNote(id: string, body: string): Promise<void> {
    const { error } = await this.supabase.rpc("add_learning_note", {
      p_learning_item_id: id,
      p_body: body,
    });
    if (error) throw new Error("Learning note could not be saved.");
  }

  async saveReflection(input: SaveReflectionInput): Promise<SavedReflection> {
    const { data, error } = await this.supabase.rpc("save_daily_journal", {
      p_entry_date: input.date,
      p_mode: input.mode,
      p_body: input.body,
      p_mood_rating: input.moodRating,
      p_energy_rating: input.energyRating,
      p_win: input.win,
      p_challenge: input.challenge,
      p_lesson: input.lesson,
      p_tomorrow: input.tomorrow,
      p_gratitude: input.gratitude,
      p_tags: input.tags,
      p_expected_version: input.expectedVersion,
    });
    if (error?.message?.includes("changed in another session")) throw new JournalConflictError();
    if (error) throw new Error("Reflection could not be saved.");
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error("Reflection could not be saved.");
    return { id: String(row.entry_id), version: Number(row.entry_version), updatedAt: String(row.entry_updated_at) };
  }

  async deleteReflection(date: string, expectedVersion: number): Promise<void> {
    const { error } = await this.supabase.rpc("delete_daily_journal", { p_entry_date: date, p_expected_version: expectedVersion });
    if (error?.message?.includes("changed in another session")) throw new JournalConflictError();
    if (error) throw new Error("Journal entry could not be deleted.");
  }

  async createMoneyTransaction(input: CreateMoneyTransactionInput): Promise<void> {
    const { error } = await this.supabase.rpc("create_money_transaction", { p_occurred_on: input.date, p_direction: input.direction, p_amount: input.amount, p_currency: input.currency, p_category: input.category, p_merchant: input.merchant, p_note: input.note, p_budget_id: input.budgetId });
    if (error) throw new Error("Transaction could not be saved.");
  }

  async createMoneyBudget(input: CreateMoneyBudgetInput): Promise<void> {
    const { error } = await this.supabase.rpc("create_money_budget", { p_name: input.name, p_category: input.category, p_amount: input.amount, p_currency: input.currency, p_period_start: input.periodStart, p_period_end: input.periodEnd });
    if (error) throw new Error("Budget could not be saved.");
  }

  async createMoneySubscription(input: CreateMoneySubscriptionInput): Promise<void> {
    const { error } = await this.supabase.rpc("create_money_subscription", { p_name: input.name, p_amount: input.amount, p_currency: input.currency, p_cadence: input.cadence, p_next_renewal_on: input.nextRenewalOn });
    if (error) throw new Error("Subscription could not be saved.");
  }

  async createHealthMetric(input: CreateHealthMetricInput): Promise<void> {
    const { error } = await this.supabase.rpc("create_health_metric", { p_name: input.name, p_unit: input.unit, p_value_type: input.valueType });
    if (error) throw new Error("Health signal could not be created.");
  }

  async logHealthMetric(input: LogHealthMetricInput): Promise<void> {
    const { error } = await this.supabase.rpc("log_health_metric", { p_metric_id: input.metricId, p_measured_at: input.measuredAt, p_numeric_value: input.numericValue, p_text_value: input.textValue, p_boolean_value: input.booleanValue, p_note: input.note });
    if (error) throw new Error("Health signal could not be logged.");
  }

  async logWorkout(input: LogWorkoutInput): Promise<void> {
    const { error } = await this.supabase.rpc("log_workout", { p_performed_at: input.performedAt, p_activity: input.activity, p_duration_minutes: input.durationMinutes, p_effort: input.effort, p_note: input.note });
    if (error) throw new Error("Activity could not be logged.");
  }

  async createShoppingItem(input: CreateShoppingItemInput): Promise<void> {
    const { error } = await this.supabase.rpc("create_shopping_item", { p_name: input.name, p_quantity: input.quantity, p_category: input.category });
    if (error) throw new Error("Shopping item could not be saved.");
  }

  async setShoppingPurchased(id: string, purchased: boolean): Promise<void> {
    const { error } = await this.supabase.rpc("set_shopping_purchased", { p_item_id: id, p_purchased: purchased });
    if (error) throw new Error("Shopping item could not be updated.");
  }

  async createRecipe(input: CreateRecipeInput): Promise<void> {
    const { error } = await this.supabase.rpc("create_recipe", { p_title: input.title, p_ingredients: input.ingredients, p_method: input.method, p_source_url: input.sourceUrl });
    if (error) throw new Error("Recipe could not be saved.");
  }

  async createWatchItem(input: CreateWatchItemInput): Promise<void> {
    const { error } = await this.supabase.rpc("create_watch_item", { p_title: input.title, p_media_type: input.mediaType, p_progress_note: input.progressNote });
    if (error) throw new Error("Watch item could not be saved.");
  }

  async updateWatchStatus(id: string, status: WatchStatus, progressNote: string): Promise<void> {
    const { error } = await this.supabase.rpc("update_watch_status", { p_item_id: id, p_status: status, p_progress_note: progressNote });
    if (error) throw new Error("Watch item could not be updated.");
  }

}

function buildOutcomesSnapshot(goals: GoalRow[], projects: ProjectRow[], milestones: MilestoneRow[], tasks: OutcomeTaskRow[]) {
  const mappedProjects = projects.map<OutcomeProject>((project) => {
    const projectTasks = tasks.filter((task) => task.project_id === project.id);
    return {
      id: project.id,
      title: project.title,
      desiredOutcome: project.desired_outcome || "Define what done will look like.",
      targetDate: project.target_date,
      openTaskCount: projectTasks.filter((task) => task.status !== "completed").length,
      completedTaskCount: projectTasks.filter((task) => task.status === "completed").length,
      milestones: milestones.filter((milestone) => milestone.project_id === project.id).map<OutcomeMilestone>((milestone) => ({
        id: milestone.id,
        title: milestone.title,
        targetDate: milestone.target_date,
        completed: Boolean(milestone.completed_at),
      })),
    };
  });
  const mappedGoals = goals.map<OutcomeGoal>((goal) => {
    const currentValue = goal.current_value === null ? null : Number(goal.current_value);
    const targetValue = goal.target_value === null ? null : Number(goal.target_value);
    return {
      id: goal.id,
      title: goal.title,
      currentValue,
      targetValue,
      unit: goal.unit || "",
      targetDate: goal.target_date,
      progressPercent: currentValue !== null && targetValue ? Math.max(0, Math.min(100, Math.round((currentValue / targetValue) * 100))) : 0,
      projects: mappedProjects.filter((project) => projects.find((row) => row.id === project.id)?.goal_id === goal.id),
    };
  });
  return {
    goals: mappedGoals,
    activeProjectCount: mappedProjects.length,
    openTaskCount: tasks.filter((task) => task.status !== "completed").length,
    nextMilestoneCount: milestones.filter((milestone) => !milestone.completed_at).length,
  };
}

function buildRoutinesSnapshot(weekStart: string, today: string, habits: HabitRow[], logs: HabitLogRow[], locale: string) {
  const days = Array.from({ length: 7 }, (_, index): RoutineDay => {
    const date = addDays(weekStart, index);
    const value = new Date(`${date}T12:00:00Z`);
    return {
      date,
      label: new Intl.DateTimeFormat(locale || "en", { weekday: "short", timeZone: "UTC" }).format(value),
      dayNumber: new Intl.DateTimeFormat(locale || "en", { day: "numeric", timeZone: "UTC" }).format(value),
      isToday: date === today,
    };
  });
  const routines = habits.map<Routine>((habit) => {
    const cadence = isCadence(habit.cadence) ? habit.cadence : { type: "daily", targetPerWeek: 7 };
    return {
      id: habit.id,
      title: habit.title,
      minimumVersion: habit.minimum_version || "Make it smaller until it feels possible.",
      cadenceLabel: cadenceLabel(cadence.type, cadence.targetPerWeek),
      targetPerWeek: cadence.targetPerWeek,
      logs: logs.filter((log) => log.habit_id === habit.id).map((log) => ({ date: log.logged_on, outcome: log.outcome })),
    };
  });
  const todayLogs = logs.filter((log) => log.logged_on === today);
  return {
    today,
    days,
    routines,
    completedToday: todayLogs.filter((log) => log.outcome === "complete").length,
    minimumToday: todayLogs.filter((log) => log.outcome === "minimum").length,
    intentionalSkipToday: todayLogs.filter((log) => log.outcome === "intentional_skip").length,
  };
}

function buildLearningSnapshot(rows: LearningItemRow[]) {
  const items = rows.map<LearningItem>((row) => ({
    id: row.id,
    title: row.title,
    itemType: row.item_type,
    creator: row.creator || "",
    url: row.url,
    status: row.status === "released" ? "saved" : row.status,
    progressValue: Number(row.progress_value ?? 0),
    progressTotal: row.progress_total === null ? null : Number(row.progress_total),
    noteCount: row.notes?.[0]?.count ?? 0,
  }));
  return {
    items,
    activeCount: items.filter((item) => item.status === "active").length,
    savedCount: items.filter((item) => item.status === "saved" || item.status === "paused").length,
    completedCount: items.filter((item) => item.status === "completed").length,
    noteCount: items.reduce((total, item) => total + item.noteCount, 0),
  };
}

function buildReflectionSnapshot(today: string, rows: ReflectionRow[], historyLimitReached = false) {
  const entries = rows.map<ReflectionEntry>((row) => ({
    id: row.id,
    date: row.entry_date,
    body: row.body || "",
    moodRating: row.mood_rating,
    energyRating: row.energy_rating,
    win: row.win || "",
    challenge: row.challenge || "",
    lesson: row.lesson || "",
    tomorrow: row.tomorrow || "",
    gratitude: row.gratitude || "",
    tags: row.tags ?? [],
    mode: row.mode ?? "guided",
    version: Number(row.version),
    updatedAt: row.updated_at,
  }));
  const moodValues = entries.flatMap((entry) => entry.moodRating === null ? [] : [entry.moodRating]);
  const energyValues = entries.flatMap((entry) => entry.energyRating === null ? [] : [entry.energyRating]);
  return {
    today,
    todayEntry: entries.find((entry) => entry.date === today) ?? null,
    recentEntries: entries,
    reflectedDays: entries.length,
    averageMood: moodValues.length ? Math.round((moodValues.reduce((sum, value) => sum + value, 0) / moodValues.length) * 10) / 10 : null,
    averageEnergy: energyValues.length ? Math.round((energyValues.reduce((sum, value) => sum + value, 0) / energyValues.length) * 10) / 10 : null,
    winsCaptured: entries.filter((entry) => Boolean(entry.win)).length,
    historyLimitReached,
  };
}

function buildMoneySnapshot(today: string, budgetRows: BudgetRow[], transactionRows: TransactionRow[], subscriptionRows: SubscriptionRow[], locale: string) {
  const transactions = transactionRows.map<MoneyTransaction>((row) => ({ id: row.id, date: row.occurred_on, direction: row.direction, amount: Number(row.amount), currency: row.currency, category: row.category || "Uncategorized", merchant: row.merchant || "", note: row.note || "" }));
  const budgets = budgetRows.map<MoneyBudget>((row) => ({ id: row.id, name: row.name, category: row.category, amount: Number(row.amount), currency: row.currency, spent: transactionRows.filter((transaction) => transaction.budget_id === row.id && transaction.direction === "expense").reduce((sum, transaction) => sum + Number(transaction.amount), 0) }));
  const subscriptions = subscriptionRows.map<MoneySubscription>((row) => ({ id: row.id, name: row.name, amount: Number(row.amount), currency: row.currency, cadence: row.cadence, nextRenewalOn: row.next_renewal_on }));
  const income = transactions.filter((transaction) => transaction.direction === "income").reduce((sum, transaction) => sum + transaction.amount, 0);
  const spent = transactions.filter((transaction) => transaction.direction === "expense").reduce((sum, transaction) => sum + transaction.amount, 0);
  const upcomingCommitments = subscriptions.filter((subscription) => subscription.nextRenewalOn && subscription.nextRenewalOn >= today && subscription.nextRenewalOn <= addDays(today, 30)).reduce((sum, subscription) => sum + subscription.amount, 0);
  const currency = budgets[0]?.currency ?? transactions[0]?.currency ?? subscriptions[0]?.currency ?? "USD";
  return {
    monthLabel: new Intl.DateTimeFormat(locale || "en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${today}T12:00:00Z`)),
    currency,
    income,
    spent,
    planned: budgets.reduce((sum, budget) => sum + budget.amount, 0),
    safeToSpend: Math.max(0, income - spent - upcomingCommitments),
    budgets,
    transactions: transactions.slice(0, 12),
    subscriptions,
    upcomingCommitments,
  };
}

function buildHealthSnapshot(metricRows: HealthMetricRow[], entryRows: HealthMetricEntryRow[], workoutRows: WorkoutRow[]) {
  const metrics = metricRows.map<HealthMetric>((metric) => ({
    id: metric.id,
    name: metric.name,
    unit: metric.unit || "",
    valueType: metric.value_type,
    entries: entryRows.filter((entry) => entry.metric_id === metric.id).slice(0, 8).map<HealthMetricEntry>((entry) => ({ id: entry.id, measuredAt: entry.measured_at, numericValue: entry.numeric_value === null ? null : Number(entry.numeric_value), textValue: entry.text_value, booleanValue: entry.boolean_value, note: entry.note || "" })),
  }));
  const workouts = workoutRows.map<WorkoutEntry>((workout) => ({ id: workout.id, performedAt: workout.performed_at, activity: workout.activity, durationMinutes: workout.duration_minutes, effort: workout.effort, note: workout.note || "" }));
  return {
    metrics,
    workouts: workouts.slice(0, 12),
    movementSessions: workouts.length,
    movementMinutes: workouts.reduce((sum, workout) => sum + (workout.durationMinutes ?? 0), 0),
    signalsLogged: metrics.reduce((sum, metric) => sum + metric.entries.length, 0),
  };
}

function buildLifestyleSnapshot(shoppingRows: ShoppingRow[], recipeRows: RecipeRow[], watchRows: WatchRow[]) {
  const shoppingItems = shoppingRows.map<ShoppingItem>((row) => ({ id: row.id, name: row.name, quantity: row.quantity || "", category: row.category || "Other", purchased: row.purchased }));
  const recipes = recipeRows.map<RecipeItem>((row) => ({ id: row.id, title: row.title, ingredients: Array.isArray(row.ingredients) ? row.ingredients.filter((item): item is string => typeof item === "string") : [], method: row.method || "", sourceUrl: row.source_url, favorite: row.favorite }));
  const watchItems = watchRows.map<WatchItem>((row) => ({ id: row.id, title: row.title, mediaType: row.media_type, status: row.status, progressNote: row.progress_note || "" }));
  return {
    shoppingItems,
    recipes,
    watchItems,
    openShoppingCount: shoppingItems.filter((item) => !item.purchased).length,
    watchingCount: watchItems.filter((item) => item.status === "watching").length,
  };
}

function isCadence(value: unknown): value is { type: string; targetPerWeek: number } {
  if (!value || typeof value !== "object") return false;
  const cadence = value as Record<string, unknown>;
  return typeof cadence.type === "string" && typeof cadence.targetPerWeek === "number";
}

function cadenceLabel(type: string, targetPerWeek: number) {
  if (type === "daily") return "Daily";
  if (type === "weekdays") return "Weekdays";
  if (type === "weekly") return "Once a week";
  return `${targetPerWeek} times a week`;
}

function mapInboxItem(item: InboxRow): InboxItem {
  return {
    id: item.id,
    body: item.body,
    kind: item.kind,
    createdAt: new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(
      Math.max(-7, Math.min(0, Math.round((new Date(item.created_at).getTime() - Date.now()) / 86400000))),
      "day",
    ),
    createdAtIso: item.created_at,
    source: item.source ?? undefined,
    sourceLabel: item.source_label ?? null,
    version: Number(item.version ?? 1),
  };
}

function relativeDate(value: string) {
  return new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(
    Math.max(-30,Math.min(0,Math.round((new Date(value).getTime()-Date.now())/86400000))),"day",
  );
}

function mapGtdTask(task: TaskRow): GtdTask {
  const energy=task.energy_level ? `${task.energy_level[0].toUpperCase()}${task.energy_level.slice(1)}` : "Medium";
  return { id:task.id,title:task.title,nextAction:task.next_action??"",list:task.gtd_list??"next_action",context:task.context??null,
    estimateMinutes:task.estimate_minutes??null,energy:energy as GtdTask["energy"],projectId:task.project_id??null,
    delegatedTo:task.delegated_to??"",followUpOn:task.follow_up_on??null,reviewOn:task.review_on??null,version:Number(task.version??1) };
}

function mapPriority(task: TaskRow): Priority {
  const energy = task.energy_level ? `${task.energy_level[0].toUpperCase()}${task.energy_level.slice(1)}` : "Medium";
  return {
    id: task.id,
    title: task.title,
    nextAction: task.next_action || "Choose the smallest visible next action",
    estimateMinutes: task.estimate_minutes ?? 25,
    energy: energy as Priority["energy"],
    completed: task.status === "completed",
  };
}

function mapWeekTask(task: TaskRow): WeekTask {
  return { ...mapPriority(task), scheduledFor: task.scheduled_for };
}

function mapFocusSession(session: FocusSessionRow): FocusSession {
  return {
    id: session.id,
    taskId: session.task_id,
    taskTitle: session.task_title,
    label: session.label,
    plannedSeconds: Number(session.planned_seconds),
    remainingSeconds: Number(session.remaining_seconds),
    focusedSeconds: Number(session.focused_seconds),
    status: session.status,
    endReason: session.end_reason,
    version: Number(session.version),
    startedAt: session.started_at,
    endsAt: session.ends_at,
    pausedAt: session.paused_at,
    lastResumedAt: session.last_resumed_at,
    completedAt: session.completed_at,
    interruptionCount: Number(session.interruption_count),
  };
}

function mapTimeBlock(event: EventRow): TimeBlock {
  return {
    id: event.id,
    taskId: event.task_id ?? null,
    title: event.title,
    description: event.description ?? "",
    startsAt: event.starts_at,
    endsAt: event.ends_at,
    blockType: event.block_type ?? "admin",
    status: event.block_status ?? "planned",
    timezone: event.timezone ?? "UTC",
    version: Number(event.version ?? 1),
  };
}

function timeBlockArgs(input: SaveTimeBlockInput) {
  return {
    p_task_id: input.taskId,
    p_title: input.title,
    p_description: input.description,
    p_local_start: input.localStart,
    p_duration_minutes: input.durationMinutes,
    p_block_type: input.blockType,
    p_timezone: input.timezone,
    p_allow_overlap: input.allowOverlap,
  };
}

function focusMutationArgs(input: FocusMutationInput) {
  return { p_session_id: input.sessionId, p_expected_version: input.expectedVersion };
}

function buildWeekSnapshot(
  weekStart: string,
  today: string,
  tasks: WeekTask[],
  backlog: WeekTask[],
  capacityMinutes: number,
  locale: string,
) {
  const days: WeekDay[] = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(weekStart, index);
    const displayDate = new Date(`${date}T12:00:00Z`);
    const dayTasks = tasks.filter((task) => task.scheduledFor === date);
    return {
      date,
      weekday: new Intl.DateTimeFormat(locale || "en", { weekday: "short", timeZone: "UTC" }).format(displayDate),
      dayNumber: new Intl.DateTimeFormat(locale || "en", { day: "numeric", timeZone: "UTC" }).format(displayDate),
      month: new Intl.DateTimeFormat(locale || "en", { month: "short", timeZone: "UTC" }).format(displayDate),
      isToday: date === today,
      tasks: dayTasks,
      plannedMinutes: dayTasks.filter((task) => !task.completed).reduce((sum, task) => sum + task.estimateMinutes, 0),
      capacityMinutes,
    };
  });
  const first = new Date(`${weekStart}T12:00:00Z`);
  const last = new Date(`${addDays(weekStart, 6)}T12:00:00Z`);
  const firstLabel = new Intl.DateTimeFormat(locale || "en", { month: "short", day: "numeric", timeZone: "UTC" }).format(first);
  const lastLabel = new Intl.DateTimeFormat(locale || "en", { month: "short", day: "numeric", timeZone: "UTC" }).format(last);
  return { label: `${firstLabel} – ${lastLabel}`, days, backlog };
}

function mapEvent(event: EventRow, timezone: string): ScheduleItem {
  const start = new Date(event.starts_at);
  const end = new Date(event.ends_at);
  const minutes = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
  return {
    id: event.id,
    time: event.all_day ? "All day" : new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: timezone }).format(start),
    title: event.title,
    detail: `${minutes} minutes · Calendar`,
    tone: "work",
  };
}

function dateKey(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: timezone }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function startOfWeekKey(date: string, weekStartsOn: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  const delta = (value.getUTCDay() - weekStartsOn + 7) % 7;
  return addDays(date, -delta);
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function zonedDayBounds(localDate: string, timezone: string) {
  const [year, month, day] = localDate.split("-").map(Number);
  const nextDate = new Date(Date.UTC(year, month - 1, day + 1));
  const nextKey = `${nextDate.getUTCFullYear()}-${String(nextDate.getUTCMonth() + 1).padStart(2, "0")}-${String(nextDate.getUTCDate()).padStart(2, "0")}`;
  return {
    startIso: localMidnightToUtc(localDate, timezone).toISOString(),
    endIso: localMidnightToUtc(nextKey, timezone).toISOString(),
  };
}

function localMidnightToUtc(localDate: string, timezone: string) {
  const [year, month, day] = localDate.split("-").map(Number);
  const guess = Date.UTC(year, month - 1, day);
  let candidate = guess - timeZoneOffset(new Date(guess), timezone);
  candidate = guess - timeZoneOffset(new Date(candidate), timezone);
  return new Date(candidate);
}

function timeZoneOffset(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23", timeZone: timezone,
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const representedAsUtc = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), Number(values.hour), Number(values.minute), Number(values.second));
  return representedAsUtc - date.getTime();
}
