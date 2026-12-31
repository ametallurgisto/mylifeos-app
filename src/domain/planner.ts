export type EnergyLevel = "Low" | "Medium" | "High";

import type { PrioritizationSnapshot, SaveTaskDecisionInput } from "@/domain/prioritization";
import type { FocusMutationInput, FocusSession, FocusSnapshot, StartFocusInput } from "@/domain/focus-session";
import type { SaveTimeBlockInput, TimeBlock, TimeBlockMutationInput, TimeBlockingSnapshot, TimeBlockStatus } from "@/domain/time-blocking";
import type { GtdList, GtdSnapshot, ProcessInboxGtdInput } from "@/domain/gtd";
import type { JournalMode } from "@/domain/journal";

export type Priority = {
  id: string;
  title: string;
  nextAction: string;
  estimateMinutes: number;
  energy: EnergyLevel;
  completed: boolean;
};

export type ScheduleItem = {
  id: string;
  time: string;
  title: string;
  detail: string;
  tone: "work" | "focus" | "personal";
};

export type InboxItem = {
  id: string;
  body: string;
  kind: string;
  createdAt: string;
  createdAtIso?: string;
  source?: string;
  sourceLabel?: string | null;
  version: number;
};

export type CreateTaskInput = {
  title: string;
  nextAction: string;
  estimateMinutes: number;
  energy: EnergyLevel;
  inboxId?: string;
  projectId?: string;
  goalId?: string;
  scheduledFor?: string | null;
};

export type OutcomeMilestone = {
  id: string;
  title: string;
  targetDate: string | null;
  completed: boolean;
};

export type OutcomeProject = {
  id: string;
  title: string;
  desiredOutcome: string;
  targetDate: string | null;
  openTaskCount: number;
  completedTaskCount: number;
  milestones: OutcomeMilestone[];
};

export type OutcomeGoal = {
  id: string;
  title: string;
  currentValue: number | null;
  targetValue: number | null;
  unit: string;
  targetDate: string | null;
  progressPercent: number;
  projects: OutcomeProject[];
};

export type OutcomesSnapshot = {
  goals: OutcomeGoal[];
  activeProjectCount: number;
  openTaskCount: number;
  nextMilestoneCount: number;
};

export type CreateOutcomeInput = {
  goalTitle: string;
  targetValue: number | null;
  unit: string;
  targetDate: string | null;
  projectTitle: string;
  desiredOutcome: string;
  milestoneTitle: string;
  milestoneDate: string | null;
};

export type RoutineOutcome = "complete" | "minimum" | "intentional_skip";

export type RoutineLog = {
  date: string;
  outcome: RoutineOutcome;
};

export type Routine = {
  id: string;
  title: string;
  minimumVersion: string;
  cadenceLabel: string;
  targetPerWeek: number;
  logs: RoutineLog[];
};

export type RoutineDay = {
  date: string;
  label: string;
  dayNumber: string;
  isToday: boolean;
};

export type RoutinesSnapshot = {
  today: string;
  days: RoutineDay[];
  routines: Routine[];
  completedToday: number;
  minimumToday: number;
  intentionalSkipToday: number;
};

export type CreateRoutineInput = {
  title: string;
  minimumVersion: string;
  cadenceType: "daily" | "weekdays" | "flexible" | "weekly";
  targetPerWeek: number;
};

export type LearningItemType = "book" | "course" | "podcast" | "article" | "video" | "other";
export type LearningStatus = "saved" | "active" | "completed" | "paused";

export type LearningItem = {
  id: string;
  title: string;
  itemType: LearningItemType;
  creator: string;
  url: string | null;
  status: LearningStatus;
  progressValue: number;
  progressTotal: number | null;
  noteCount: number;
};

export type LearningSnapshot = {
  items: LearningItem[];
  activeCount: number;
  savedCount: number;
  completedCount: number;
  noteCount: number;
};

export type CreateLearningItemInput = {
  title: string;
  itemType: LearningItemType;
  creator: string;
  url: string;
  progressTotal: number | null;
};

export type ReflectionEntry = {
  id: string;
  date: string;
  body: string;
  moodRating: number | null;
  energyRating: number | null;
  win: string;
  challenge: string;
  lesson: string;
  tomorrow: string;
  gratitude: string;
  tags: string[];
  mode: JournalMode;
  version: number;
  updatedAt: string;
};

export type ReflectionSnapshot = {
  today: string;
  todayEntry: ReflectionEntry | null;
  recentEntries: ReflectionEntry[];
  reflectedDays: number;
  averageMood: number | null;
  averageEnergy: number | null;
  winsCaptured: number;
  historyLimitReached: boolean;
};

export type SaveReflectionInput = {
  date: string;
  body: string;
  moodRating: number | null;
  energyRating: number | null;
  win: string;
  challenge: string;
  lesson: string;
  tomorrow: string;
  gratitude: string;
  tags: string[];
  mode: JournalMode;
  expectedVersion: number;
};

export type SavedReflection = { id: string; version: number; updatedAt: string };

export type MoneyDirection = "income" | "expense";

export type MoneyBudget = {
  id: string;
  name: string;
  category: string;
  amount: number;
  spent: number;
  currency: string;
};

export type MoneyTransaction = {
  id: string;
  date: string;
  direction: MoneyDirection;
  amount: number;
  currency: string;
  category: string;
  merchant: string;
  note: string;
};

export type MoneySubscription = {
  id: string;
  name: string;
  amount: number;
  currency: string;
  cadence: "weekly" | "monthly" | "quarterly" | "yearly" | "custom";
  nextRenewalOn: string | null;
};

export type MoneySnapshot = {
  monthLabel: string;
  currency: string;
  income: number;
  spent: number;
  planned: number;
  safeToSpend: number;
  budgets: MoneyBudget[];
  transactions: MoneyTransaction[];
  subscriptions: MoneySubscription[];
  upcomingCommitments: number;
};

export type CreateMoneyTransactionInput = {
  date: string;
  direction: MoneyDirection;
  amount: number;
  currency: string;
  category: string;
  merchant: string;
  note: string;
  budgetId: string | null;
};

export type CreateMoneyBudgetInput = {
  name: string;
  category: string;
  amount: number;
  currency: string;
  periodStart: string;
  periodEnd: string;
};

export type CreateMoneySubscriptionInput = {
  name: string;
  amount: number;
  currency: string;
  cadence: MoneySubscription["cadence"];
  nextRenewalOn: string | null;
};

export type HealthMetricValueType = "number" | "text" | "boolean";

export type HealthMetricEntry = {
  id: string;
  measuredAt: string;
  numericValue: number | null;
  textValue: string | null;
  booleanValue: boolean | null;
  note: string;
};

export type HealthMetric = {
  id: string;
  name: string;
  unit: string;
  valueType: HealthMetricValueType;
  entries: HealthMetricEntry[];
};

export type WorkoutEntry = {
  id: string;
  performedAt: string;
  activity: string;
  durationMinutes: number | null;
  effort: number | null;
  note: string;
};

export type HealthSnapshot = {
  metrics: HealthMetric[];
  workouts: WorkoutEntry[];
  movementSessions: number;
  movementMinutes: number;
  signalsLogged: number;
};

export type CreateHealthMetricInput = { name: string; unit: string; valueType: HealthMetricValueType };
export type LogHealthMetricInput = { metricId: string; measuredAt: string; numericValue: number | null; textValue: string | null; booleanValue: boolean | null; note: string };
export type LogWorkoutInput = { performedAt: string; activity: string; durationMinutes: number | null; effort: number | null; note: string };

export type ShoppingItem = { id: string; name: string; quantity: string; category: string; purchased: boolean };
export type RecipeItem = { id: string; title: string; ingredients: string[]; method: string; sourceUrl: string | null; favorite: boolean };
export type WatchStatus = "saved" | "watching" | "completed" | "released";
export type WatchMediaType = "film" | "series" | "documentary" | "video" | "other";
export type WatchItem = { id: string; title: string; mediaType: WatchMediaType; status: WatchStatus; progressNote: string };

export type LifestyleSnapshot = {
  shoppingItems: ShoppingItem[];
  recipes: RecipeItem[];
  watchItems: WatchItem[];
  openShoppingCount: number;
  watchingCount: number;
};

export type CreateShoppingItemInput = { name: string; quantity: string; category: string };
export type CreateRecipeInput = { title: string; ingredients: string[]; method: string; sourceUrl: string };
export type CreateWatchItemInput = { title: string; mediaType: WatchMediaType; progressNote: string };

export type WeekTask = Priority & {
  scheduledFor: string | null;
};

export type WeekDay = {
  date: string;
  weekday: string;
  dayNumber: string;
  month: string;
  isToday: boolean;
  tasks: WeekTask[];
  plannedMinutes: number;
  capacityMinutes: number;
};

export type WeekSnapshot = {
  label: string;
  days: WeekDay[];
  backlog: WeekTask[];
};

export type ReviewSnapshot = {
  weekStart: string;
  nextWeekStart: string;
  label: string;
  completedTasks: WeekTask[];
  openTasks: WeekTask[];
  inboxCount: number;
  completed: boolean;
  intention: string;
};

export type ReviewTaskDecision = {
  taskId: string;
  targetDate: string | null;
};

export type CompleteReviewInput = {
  weekStart: string;
  win: string;
  reflection: string;
  outcomes: string[];
  intention: string;
  taskDecisions: ReviewTaskDecision[];
  gtdChecklist: {
    inbox_clarified: boolean;
    waiting_followed_up: boolean;
    someday_reviewed: boolean;
    projects_have_actions: boolean;
    calendar_reviewed: boolean;
  };
};

export type PlannerSnapshot = {
  userName: string;
  timezone?: string;
  guidedMode: boolean;
  reducedMotion: boolean;
  dateLabel: string;
  priorities: Priority[];
  schedule: ScheduleItem[];
  inboxItems: InboxItem[];
  inboxCount: number;
  dueTodayCount: number;
  overdueCount: number;
  scheduledMinutes: number;
  timeBlockedTaskIds: string[];
  availableMinutes: number;
  week: WeekSnapshot;
  review: ReviewSnapshot;
  outcomes: OutcomesSnapshot;
  routines: RoutinesSnapshot;
  learning: LearningSnapshot;
  reflection: ReflectionSnapshot;
  money: MoneySnapshot;
  health: HealthSnapshot;
  lifestyle: LifestyleSnapshot;
  prioritization: PrioritizationSnapshot;
  focus: FocusSnapshot;
  timeBlocking: TimeBlockingSnapshot;
  gtd: GtdSnapshot;
};

export interface PlannerRepository {
  getToday(): Promise<PlannerSnapshot>;
  savePriority(priority: Priority): Promise<void>;
  saveTaskDecision(input: SaveTaskDecisionInput): Promise<void>;
  startFocusSession(input: StartFocusInput): Promise<FocusSession>;
  pauseFocusSession(input: FocusMutationInput): Promise<FocusSession>;
  resumeFocusSession(input: FocusMutationInput): Promise<FocusSession>;
  finishFocusSession(input: FocusMutationInput): Promise<FocusSession>;
  interruptFocusSession(input: FocusMutationInput & { note: string }): Promise<FocusSession>;
  reconcileFocusSession(input: FocusMutationInput): Promise<FocusSession>;
  createTimeBlock(input: SaveTimeBlockInput): Promise<TimeBlock>;
  updateTimeBlock(input: SaveTimeBlockInput & { id: string; expectedVersion: number }): Promise<TimeBlock>;
  setTimeBlockStatus(input: TimeBlockMutationInput & { status: Exclude<TimeBlockStatus, "moved" | "released"> }): Promise<TimeBlock>;
  releaseTimeBlock(input: TimeBlockMutationInput): Promise<TimeBlock>;
  capture(text: string): Promise<InboxItem>;
  createTodayTask(input: CreateTaskInput): Promise<Priority>;
  processInboxToToday(input: CreateTaskInput & { inboxId: string }): Promise<Priority>;
  dismissInboxItem(id: string): Promise<void>;
  processInboxGtd(input: ProcessInboxGtdInput): Promise<string>;
  setTaskGtdList(input: { taskId: string; expectedVersion: number; list: GtdList; context: string | null; delegatedTo: string; followUpOn: string | null; reviewOn: string | null; nextAction:string }): Promise<void>;
  rescheduleTask(id: string, scheduledFor: string | null): Promise<void>;
  completeWeeklyReview(input: CompleteReviewInput): Promise<string>;
  createOutcome(input: CreateOutcomeInput): Promise<void>;
  setMilestoneCompletion(id: string, completed: boolean): Promise<void>;
  createRoutine(input: CreateRoutineInput): Promise<void>;
  logRoutine(id: string, date: string, outcome: RoutineOutcome, note: string): Promise<void>;
  createLearningItem(input: CreateLearningItemInput): Promise<void>;
  updateLearningProgress(id: string, progressValue: number, status: LearningStatus): Promise<void>;
  addLearningNote(id: string, body: string): Promise<void>;
  saveReflection(input: SaveReflectionInput): Promise<SavedReflection>;
  deleteReflection(date: string, expectedVersion: number): Promise<void>;
  createMoneyTransaction(input: CreateMoneyTransactionInput): Promise<void>;
  createMoneyBudget(input: CreateMoneyBudgetInput): Promise<void>;
  createMoneySubscription(input: CreateMoneySubscriptionInput): Promise<void>;
  createHealthMetric(input: CreateHealthMetricInput): Promise<void>;
  logHealthMetric(input: LogHealthMetricInput): Promise<void>;
  logWorkout(input: LogWorkoutInput): Promise<void>;
  createShoppingItem(input: CreateShoppingItemInput): Promise<void>;
  setShoppingPurchased(id: string, purchased: boolean): Promise<void>;
  createRecipe(input: CreateRecipeInput): Promise<void>;
  createWatchItem(input: CreateWatchItemInput): Promise<void>;
  updateWatchStatus(id: string, status: WatchStatus, progressNote: string): Promise<void>;
}
