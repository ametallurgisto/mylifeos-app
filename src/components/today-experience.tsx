"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { EnergyLevel, HealthMetric, HealthMetricValueType, HealthSnapshot, InboxItem, LearningItem, LearningItemType, LearningSnapshot, LearningStatus, LifestyleSnapshot, MoneyDirection, MoneySnapshot, OutcomeProject, OutcomesSnapshot, PlannerSnapshot, Priority, ReflectionEntry, ReviewSnapshot, RoutineOutcome, RoutinesSnapshot, ShoppingItem, WatchItem, WatchMediaType, WatchStatus, WeekSnapshot, WeekTask } from "@/domain/planner";
import { buildAttentionItems, getTomorrowDate, summarizeAttention, type AttentionItem, type TriageAction } from "@/domain/attention";
import { buildEnergyAdaptation, buildLivingSignals, buildShutdownSummary, type DayEnergyMode } from "@/domain/daily-intelligence";
import { parseSmartCapture, suggestInboxRouting } from "@/domain/smart-capture";
import { LIFE_HUB_TABS, PRIMARY_ANCHORS, REFLECT_SUBTABS, getAnchorForView, getSubtabsForAnchor, isLifeHubView, isPlanSubView, isReflectSubView, resolveAnchorTargetView, type AppView, type LifeHubView, type PlanSubView, type PrimaryAnchor, type ReflectSubView } from "@/domain/navigation";
import { captureInboxItem, completeWeeklyReview, createHealthMetric, createLearningItem, createMoneyBudget, createMoneySubscription, createMoneyTransaction, createOutcome, createRecipe, createRoutine, createShoppingItem, createWatchItem, dismissInboxItem, logHealthMetric, logWorkout, rescheduleWeekTask, saveDailyReflection, saveLearningNote, saveLearningProgress, saveMilestoneCompletion, savePriorityCompletion, saveRoutineLog, saveTodayTask, setShoppingPurchased, updateWatchStatus } from "@/app/app/actions";
import { createClient } from "@/lib/supabase/client";
import { AppearanceControls, useAppearance } from "@/components/appearance-provider";
import { BrandMark, LifeOsIcon } from "@/components/icons";
import { AmbientBackdrop, AnimatedCheckmark, CapacityRingSvg, CelebrationBurst, GlassSpotlightCard, ViewTransition } from "@/components/motion-primitives";
import { GlobalSearch, type QuickCommandId } from "@/components/global-search";
import { NotificationCenter } from "@/components/notification-center";
import { ShutdownRitualModal, StartFreshModal } from "@/components/ritual-modals";
import { PrioritizeView } from "@/components/prioritize-view";
import { FocusSessionView } from "@/components/focus-session-view";
import { TimeBlockingView } from "@/components/time-blocking-view";
import { GtdWorkspace } from "@/components/gtd-workspace";
import { JournalWorkspace, TodayJournalCard } from "@/components/journal-workspace";

const planViewLabels: Record<PlanSubView, string> = {
  inbox: "Inbox",
  gtd: "GTD",
  prioritize: "Prioritize",
  "time-blocks": "Time blocks",
  week: "Week",
};

type ReviewDecision = "keep" | "next_week" | "backlog";

export function TodayExperience({ initialSnapshot, cloudMode = false }: { initialSnapshot: PlannerSnapshot; cloudMode?: boolean }) {
  const router = useRouter();
  const { play } = useAppearance();
  const [activeView, setActiveView] = useState<AppView>("today");
  const [anchorMemory, setAnchorMemory] = useState<{ plan: PlanSubView; reflect: ReflectSubView; life: LifeHubView }>({
    plan: "inbox",
    reflect: "reflection",
    life: "outcomes",
  });
  const [lifeRailOpen, setLifeRailOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [snoozedAttentionIds, setSnoozedAttentionIds] = useState<string[]>([]);
  const [triageBusyId, setTriageBusyId] = useState<string | null>(null);
  const [burstKeys, setBurstKeys] = useState<Record<string, number>>({});
  const [priorities, setPriorities] = useState(initialSnapshot.priorities);
  const [week, setWeek] = useState(initialSnapshot.week);
  const [inboxItems, setInboxItems] = useState(initialSnapshot.inboxItems);
  const [inboxCount, setInboxCount] = useState(initialSnapshot.inboxCount);
  const lastFocusRefreshRef = useRef(0);
  const plannerTimezone = initialSnapshot.timezone ?? "UTC";
  const plannerCurrency = initialSnapshot.money.currency || "USD";
  const gtdInitial=useMemo(()=>({...initialSnapshot.gtd,inbox:inboxItems}),[initialSnapshot.gtd,inboxItems]);
  // Only a changed server Inbox restarts Clarify, so edits to other lists never clear a half-filled form.
  const gtdInboxRevision=useMemo(()=>cloudMode?initialSnapshot.inboxItems.map((item)=>`${item.id}:${item.version}`).join("|"):"demo-gtd",[cloudMode,initialSnapshot.inboxItems]);
  const [selectedEnergyMode, setSelectedEnergyMode] = useState<DayEnergyMode | null>(null);
  const [captureOverride, setCaptureOverride] = useState<"auto" | "inbox" | "task">("auto");
  const [freshStartOpen, setFreshStartOpen] = useState(false);
  const [shutdownOpen, setShutdownOpen] = useState(false);
  const [ritualBusy, setRitualBusy] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [captureText, setCaptureText] = useState("");
  const [taskOpen, setTaskOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskNextAction, setTaskNextAction] = useState("");
  const [taskEstimate, setTaskEstimate] = useState(25);
  const [taskEnergy, setTaskEnergy] = useState<EnergyLevel>("Medium");
  const [taskScheduledFor, setTaskScheduledFor] = useState("");
  const [sourceInboxId, setSourceInboxId] = useState<string | undefined>();
  const [sourceProject, setSourceProject] = useState<OutcomeProject | undefined>();
  const [sourceGoalId, setSourceGoalId] = useState<string | undefined>();
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [reviewStep, setReviewStep] = useState(1);
  const [reviewWin, setReviewWin] = useState("");
  const [reviewReflection, setReviewReflection] = useState("");
  const [reviewOutcomes, setReviewOutcomes] = useState(["", "", ""]);
  const [reviewIntention, setReviewIntention] = useState(initialSnapshot.review.intention);
  const [reviewDecisions, setReviewDecisions] = useState<Record<string, ReviewDecision>>(() => Object.fromEntries(initialSnapshot.review.openTasks.map((task) => [task.id, "keep"])));
  const [reviewCompleted, setReviewCompleted] = useState(initialSnapshot.review.completed);
  const [gtdChecklist,setGtdChecklist]=useState<Record<string,boolean>>({inbox_clarified:false,waiting_followed_up:false,someday_reviewed:false,projects_have_actions:false,calendar_reviewed:false});
  const [outcomeOpen, setOutcomeOpen] = useState(false);
  const [goalTitle, setGoalTitle] = useState("");
  const [targetValue, setTargetValue] = useState("");
  const [targetUnit, setTargetUnit] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [projectTitle, setProjectTitle] = useState("");
  const [desiredOutcome, setDesiredOutcome] = useState("");
  const [milestoneTitle, setMilestoneTitle] = useState("");
  const [milestoneDate, setMilestoneDate] = useState("");
  const [milestoneOverrides, setMilestoneOverrides] = useState<Record<string, boolean>>({});
  const [routineOpen, setRoutineOpen] = useState(false);
  const [routineTitle, setRoutineTitle] = useState("");
  const [minimumVersion, setMinimumVersion] = useState("");
  const [cadenceType, setCadenceType] = useState<"daily" | "weekdays" | "flexible" | "weekly">("daily");
  const [targetPerWeek, setTargetPerWeek] = useState(7);
  const [routineOverrides, setRoutineOverrides] = useState<Record<string, RoutineOutcome>>({});
  const [learningOpen, setLearningOpen] = useState(false);
  const [learningTitle, setLearningTitle] = useState("");
  const [learningType, setLearningType] = useState<LearningItemType>("book");
  const [learningCreator, setLearningCreator] = useState("");
  const [learningUrl, setLearningUrl] = useState("");
  const [learningTotal, setLearningTotal] = useState("");
  const [learningOverrides, setLearningOverrides] = useState<Record<string, { progressValue: number; status: LearningStatus }>>({});
  const [noteItem, setNoteItem] = useState<LearningItem | null>(null);
  const [learningNote, setLearningNote] = useState("");
  const [moneyOpen, setMoneyOpen] = useState(false);
  const [moneyKind, setMoneyKind] = useState<"transaction" | "budget" | "subscription">("transaction");
  const [moneyDirection, setMoneyDirection] = useState<MoneyDirection>("expense");
  const [moneyName, setMoneyName] = useState("");
  const [moneyAmount, setMoneyAmount] = useState("");
  const [moneyCategory, setMoneyCategory] = useState("");
  const [moneyCurrency, setMoneyCurrency] = useState(initialSnapshot.money.currency);
  const [moneyDate, setMoneyDate] = useState(initialSnapshot.reflection.today);
  const [moneyNote, setMoneyNote] = useState("");
  const [moneyBudgetId, setMoneyBudgetId] = useState<string | null>(null);
  const [moneyCadence, setMoneyCadence] = useState<"weekly" | "monthly" | "quarterly" | "yearly" | "custom">("monthly");
  const [healthOpen, setHealthOpen] = useState(false);
  const [healthKind, setHealthKind] = useState<"entry" | "metric" | "activity">("entry");
  const [healthMetricId, setHealthMetricId] = useState(initialSnapshot.health.metrics[0]?.id ?? "");
  const [healthName, setHealthName] = useState("");
  const [healthUnit, setHealthUnit] = useState("");
  const [healthValueType, setHealthValueType] = useState<HealthMetricValueType>("number");
  const [healthValue, setHealthValue] = useState("");
  const [healthBoolean, setHealthBoolean] = useState(false);
  const [healthDate, setHealthDate] = useState(initialSnapshot.reflection.today);
  const [healthDuration, setHealthDuration] = useState("");
  const [healthEffort, setHealthEffort] = useState("");
  const [healthNote, setHealthNote] = useState("");
  const [lifestyleOpen, setLifestyleOpen] = useState(false);
  const [lifestyleKind, setLifestyleKind] = useState<"shopping" | "recipe" | "watch">("shopping");
  const [lifestyleTitle, setLifestyleTitle] = useState("");
  const [lifestyleDetail, setLifestyleDetail] = useState("");
  const [lifestyleCategory, setLifestyleCategory] = useState("");
  const [lifestyleMethod, setLifestyleMethod] = useState("");
  const [lifestyleUrl, setLifestyleUrl] = useState("");
  const [watchMediaType, setWatchMediaType] = useState<WatchMediaType>("film");
  const [shoppingOverrides, setShoppingOverrides] = useState<Record<string, boolean>>({});
  const [watchOverrides, setWatchOverrides] = useState<Record<string, WatchStatus>>({});
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  const [journalTodayOverride, setJournalTodayOverride] = useState<ReflectionEntry | null>(null);
  const [seenTodayEntry, setSeenTodayEntry] = useState(initialSnapshot.reflection.todayEntry);
  if (cloudMode && seenTodayEntry !== initialSnapshot.reflection.todayEntry) {
    setSeenTodayEntry(initialSnapshot.reflection.todayEntry);
    // A newer server entry, or a new day, replaces the copy kept from local editing.
    if (journalTodayOverride && (
      journalTodayOverride.date !== initialSnapshot.reflection.today
      || (initialSnapshot.reflection.todayEntry?.version ?? 0) > journalTodayOverride.version
    )) setJournalTodayOverride(null);
  }
  const journalSnapshot = useMemo(() => ({ ...initialSnapshot.reflection, todayEntry: journalTodayOverride ?? initialSnapshot.reflection.todayEntry }), [initialSnapshot.reflection, journalTodayOverride]);

  const searchSnapshot = useMemo(() => ({ ...initialSnapshot, priorities, inboxItems, inboxCount, week }), [initialSnapshot, inboxCount, inboxItems, priorities, week]);

  const [syncedSnapshot, setSyncedSnapshot] = useState({
    priorities: initialSnapshot.priorities,
    week: initialSnapshot.week,
    inboxItems: initialSnapshot.inboxItems,
    inboxCount: initialSnapshot.inboxCount,
  });
  if (
    cloudMode && (
      syncedSnapshot.priorities !== initialSnapshot.priorities
      || syncedSnapshot.week !== initialSnapshot.week
      || syncedSnapshot.inboxItems !== initialSnapshot.inboxItems
      || syncedSnapshot.inboxCount !== initialSnapshot.inboxCount
    )
  ) {
    setSyncedSnapshot({
      priorities: initialSnapshot.priorities,
      week: initialSnapshot.week,
      inboxItems: initialSnapshot.inboxItems,
      inboxCount: initialSnapshot.inboxCount,
    });
    setPriorities(initialSnapshot.priorities);
    setWeek(initialSnapshot.week);
    setInboxItems(initialSnapshot.inboxItems);
    setInboxCount(initialSnapshot.inboxCount);
  }

  useEffect(() => {
    if (!cloudMode) return;
    const refreshIfStale = () => {
      if (document.visibilityState === "hidden") return;
      const now = Date.now();
      if (now - lastFocusRefreshRef.current < 15_000) return;
      lastFocusRefreshRef.current = now;
      router.refresh();
    };
    window.addEventListener("focus", refreshIfStale);
    document.addEventListener("visibilitychange", refreshIfStale);
    return () => {
      window.removeEventListener("focus", refreshIfStale);
      document.removeEventListener("visibilitychange", refreshIfStale);
    };
  }, [cloudMode, router]);
  const tomorrowDate = useMemo(() => getTomorrowDate(searchSnapshot), [searchSnapshot]);
  const energyAdaptation = useMemo(
    () => buildEnergyAdaptation(searchSnapshot, priorities, selectedEnergyMode),
    [priorities, searchSnapshot, selectedEnergyMode],
  );
  const livingSignals = useMemo(
    () => buildLivingSignals(searchSnapshot, routineOverrides),
    [routineOverrides, searchSnapshot],
  );
  const shutdownSummary = useMemo(
    () => buildShutdownSummary(searchSnapshot, priorities, routineOverrides),
    [priorities, routineOverrides, searchSnapshot],
  );
  const parsedCapture = useMemo(
    () => parseSmartCapture(captureText, initialSnapshot.reflection.today, initialSnapshot.money.currency),
    [captureText, initialSnapshot.money.currency, initialSnapshot.reflection.today],
  );
  const effectiveCaptureKind = captureOverride === "auto" ? parsedCapture.kind : captureOverride;
  const visiblePriorities = energyAdaptation.orderedPriorities;
  const snoozedSet = useMemo(() => new Set(snoozedAttentionIds), [snoozedAttentionIds]);
  const attentionItems = useMemo(
    () => buildAttentionItems(searchSnapshot, { snoozedIds: snoozedSet, milestoneOverrides, routineOverrides }),
    [milestoneOverrides, routineOverrides, searchSnapshot, snoozedSet],
  );
  const attentionSummary = useMemo(() => summarizeAttention(attentionItems), [attentionItems]);
  const topAttentionItem = attentionItems[0] ?? null;
  const activeAnchor = getAnchorForView(activeView);
  const activeSubtabs = getSubtabsForAnchor(activeAnchor);
  const focusRunning = initialSnapshot.focus.current?.status === "running";
  const planHasUrgent = useMemo(
    () => attentionItems.some((item) => item.anchor === "plan" && item.urgency === "now"),
    [attentionItems],
  );
  const lifeHasUrgent = useMemo(
    () => attentionItems.some((item) => item.anchor === "life" && item.urgency === "now"),
    [attentionItems],
  );
  const nextPriority = energyAdaptation.recommendedTask;
  const completed = priorities.filter((item) => item.completed).length;
  const blockedTaskIds = new Set(initialSnapshot.timeBlockedTaskIds);
  const priorityMinutes = priorities.filter((item) => !item.completed && !blockedTaskIds.has(item.id)).reduce((sum, item) => sum + item.estimateMinutes, 0);
  const initialUnblockedPriorityMinutes = initialSnapshot.priorities.filter((item) => !item.completed && !blockedTaskIds.has(item.id)).reduce((sum,item) => sum+item.estimateMinutes,0);
  const eventMinutes = Math.max(0, initialSnapshot.scheduledMinutes - initialUnblockedPriorityMinutes);
  const scheduledMinutes = priorityMinutes + eventMinutes;
  const capacity = Math.round((scheduledMinutes / initialSnapshot.availableMinutes) * 100);
  const selectedHealthMetric = initialSnapshot.health.metrics.find((item) => item.id === healthMetricId);

  useEffect(() => {
    if (!mobileMoreOpen) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        play("modalClose");
        setMobileMoreOpen(false);
      }
    }
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [mobileMoreOpen, play]);

  useEffect(() => {
    function handleQuickCaptureKey(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key.toLowerCase() !== "n") return;
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, textarea, select, [contenteditable='true']")) return;
      const modalOpen = captureOpen || searchOpen || notificationOpen || taskOpen || freshStartOpen || shutdownOpen || mobileMoreOpen || outcomeOpen || routineOpen || learningOpen || moneyOpen || healthOpen || lifestyleOpen || Boolean(noteItem);
      if (modalOpen) return;
      event.preventDefault();
      setCaptureOverride("auto");
      play("modalOpen");
      setCaptureOpen(true);
    }
    window.addEventListener("keydown", handleQuickCaptureKey);
    return () => window.removeEventListener("keydown", handleQuickCaptureKey);
  }, [captureOpen, freshStartOpen, healthOpen, learningOpen, lifestyleOpen, mobileMoreOpen, moneyOpen, noteItem, notificationOpen, outcomeOpen, play, routineOpen, searchOpen, shutdownOpen, taskOpen]);

  function navigateTo(view: AppView) {
    if (isPlanSubView(view)) {
      setAnchorMemory((current) => ({ ...current, plan: view }));
    } else if (isReflectSubView(view)) {
      setAnchorMemory((current) => ({ ...current, reflect: view }));
    } else if (isLifeHubView(view)) {
      setAnchorMemory((current) => ({ ...current, life: view }));
      setLifeRailOpen(true);
    }
    setMobileMoreOpen(false);
    if (view !== activeView) play("tap");
    setActiveView(view);
  }

  function selectAnchor(anchor: PrimaryAnchor) {
    if (anchor === "life") {
      if (activeAnchor === "life") {
        play("tap");
        setLifeRailOpen((open) => !open);
      } else {
        setLifeRailOpen(true);
        navigateTo(resolveAnchorTargetView("life", anchorMemory));
      }
      return;
    }
    navigateTo(resolveAnchorTargetView(anchor, anchorMemory));
  }

  async function handleTriageAction(item: AttentionItem, action: TriageAction) {
    if (action.kind === "start_focus") {
      play("focusStart");
      setFocusTaskId(action.taskId);
      setNotificationOpen(false);
      navigateTo("focus");
      return;
    }
    if (action.kind === "promote_inbox") {
      const inboxItem = inboxItems.find((entry) => entry.id === action.inboxId);
      play("modalOpen");
      setNotificationOpen(false);
      openTaskComposer(inboxItem ?? { id: action.inboxId, body: action.body, kind: "capture", createdAt: "Inbox", version: 1 });
      return;
    }
    if (action.kind === "snooze") {
      setSnoozedAttentionIds((current) => (current.includes(action.itemId) ? current : [...current, action.itemId]));
      play("toggleOff");
      setNotice("Tucked away for today.");
      return;
    }
    if (action.kind === "navigate") {
      setNotificationOpen(false);
      navigateTo(action.view);
      return;
    }

    setTriageBusyId(item.id);
    try {
      if (action.kind === "complete_priority") {
        const existing = priorities.find((entry) => entry.id === action.taskId);
        if (existing) {
          await togglePriority(existing);
        } else {
          setWeek((current) => updateWeekTask(current, action.taskId, (task) => ({ ...task, completed: true })));
          play("complete");
          setNotice("Task completed. Nicely done.");
          if (cloudMode) {
            const result = await savePriorityCompletion(action.taskId, true);
            setNotice(result.message);
            if (!result.ok) {
              setWeek((current) => updateWeekTask(current, action.taskId, (task) => ({ ...task, completed: false })));
            }
          }
        }
        return;
      }
      if (action.kind === "reschedule_task") {
        const existingWeekTask = [...week.days.flatMap((day) => day.tasks), ...week.backlog].find((entry) => entry.id === action.taskId);
        const fallbackPriority = priorities.find((entry) => entry.id === action.taskId);
        const fallbackDecision = initialSnapshot.prioritization.tasks.find((entry) => entry.id === action.taskId);
        const task: WeekTask | null = existingWeekTask
          ?? (fallbackPriority
            ? { ...fallbackPriority, scheduledFor: week.days.find((day) => day.isToday)?.date ?? null }
            : fallbackDecision
              ? {
                  id: fallbackDecision.id,
                  title: fallbackDecision.title,
                  nextAction: fallbackDecision.nextAction,
                  estimateMinutes: fallbackDecision.estimateMinutes,
                  energy: fallbackDecision.energy,
                  completed: false,
                  scheduledFor: fallbackDecision.scheduledFor,
                }
              : null);
        if (!task) {
          setNotice("Open Week to reschedule this task.");
          return;
        }
        play("tap");
        await rescheduleTask(task, action.targetDate);
        return;
      }
      if (action.kind === "dismiss_inbox") {
        await dismissInbox(action.inboxId);
        return;
      }
      if (action.kind === "log_routine") {
        await logRoutine(action.routineId, action.outcome);
        return;
      }
      if (action.kind === "complete_milestone") {
        await toggleMilestone(action.milestoneId, false);
      }
    } finally {
      setTriageBusyId(null);
    }
  }

  async function togglePriority(priority: Priority) {
    if (saving) return;
    const completed = !priority.completed;
    setPriorities((current) =>
      current.map((item) =>
        item.id === priority.id ? { ...item, completed } : item,
      ),
    );
    if (completed) {
      setBurstKeys((current) => ({ ...current, [priority.id]: (current[priority.id] ?? 0) + 1 }));
      play("complete");
    } else {
      play("uncomplete");
    }
    setWeek((current) => updateWeekTask(current, priority.id, (task) => ({ ...task, completed })));
    setNotice(completed ? "Priority completed. Nicely done." : "Priority returned to Today.");

    if (cloudMode) {
      setSaving(true);
      const result = await savePriorityCompletion(priority.id, completed);
      setSaving(false);
      setNotice(result.message);
      if (!result.ok) {
        setPriorities((current) => current.map((item) => item.id === priority.id ? { ...item, completed: priority.completed } : item));
        setWeek((current) => updateWeekTask(current, priority.id, (task) => ({ ...task, completed: priority.completed })));
      }
    }
  }

  function openFreshStart() {
    play("modalOpen");
    setMobileMoreOpen(false);
    setFreshStartOpen(true);
  }

  function openShutdown() {
    play("modalOpen");
    setMobileMoreOpen(false);
    setShutdownOpen(true);
  }

  function closeCaptureModal() {
    setCaptureOpen(false);
    setCaptureOverride("auto");
  }

  function handleQuickCommand(commandId: QuickCommandId) {
    if (commandId === "capture") {
      setCaptureOverride("auto");
      play("modalOpen");
      setCaptureOpen(true);
      return;
    }
    if (commandId === "focus") {
      navigateTo("focus");
      return;
    }
    if (commandId === "shutdown") {
      openShutdown();
      return;
    }
    if (commandId === "fresh-start") {
      openFreshStart();
      return;
    }
    if (commandId === "triage") {
      play("modalOpen");
      setNotificationOpen(true);
      return;
    }
    selectAnchor(commandId);
  }

  async function parkFocusThought(text: string): Promise<boolean> {
    if (cloudMode) {
      const result = await captureInboxItem(text);
      setNotice(result.message);
      if (!result.ok) return false;
      if (result.item) {
        setInboxItems((items) => [result.item as InboxItem, ...items]);
        setInboxCount((count) => count + 1);
      }
      return true;
    }
    setInboxItems((items) => [{ id: `preview-inbox-${Date.now()}`, body: text, kind: "capture", createdAt: "Just now", createdAtIso: new Date().toISOString(), version: 1 }, ...items]);
    setInboxCount((count) => count + 1);
    setNotice("Parked safely in Inbox without breaking focus.");
    return true;
  }

  async function handleApplyFreshStart(moveIds: string[], remainingMinutes: number) {
    if (ritualBusy) return;
    setRitualBusy(true);
    const targetDate = tomorrowDate;
    const keptCount = Math.max(0, priorities.filter((item) => !item.completed && !moveIds.includes(item.id)).length);
    try {
      if (moveIds.length > 0 && targetDate) {
        const toMove = priorities.filter((item) => moveIds.includes(item.id));
        let failedCount = 0;
        for (const item of toMove) {
          if (cloudMode) {
            const result = await rescheduleWeekTask({ id: item.id, scheduledFor: targetDate });
            if (!result.ok) {
              failedCount += 1;
              continue;
            }
          }
          setPriorities((current) => current.filter((entry) => entry.id !== item.id));
          setWeek((current) => moveWeekTask(current, item.id, targetDate));
        }
        if (failedCount > 0) {
          setNotice(`${failedCount} ${failedCount === 1 ? "task" : "tasks"} could not move. Please review Week.`);
        } else {
          setNotice(`Fresh start ready — ${keptCount} focused for the next ${remainingMinutes} min.`);
        }
      } else {
        setNotice(`Fresh start ready — Gentle mode set for the next ${remainingMinutes} min.`);
      }
      setSelectedEnergyMode("low");
      play("toggleOn");
      setFreshStartOpen(false);
    } finally {
      setRitualBusy(false);
    }
  }

  async function handleShutdownTaskAction(priority: Priority, action: "done" | "tomorrow" | "backlog") {
    if (ritualBusy) return;
    setRitualBusy(true);
    try {
      if (action === "done") {
        await togglePriority(priority);
        return;
      }
      const targetDate = action === "tomorrow" ? tomorrowDate : null;
      const weekTask = [...week.days.flatMap((day) => day.tasks), ...week.backlog].find((entry) => entry.id === priority.id)
        ?? { ...priority, scheduledFor: week.days.find((day) => day.isToday)?.date ?? null };
      play("tap");
      await rescheduleTask(weekTask, targetDate);
    } finally {
      setRitualBusy(false);
    }
  }

  async function handleCompleteShutdown(payload: {
    win: string;
    tomorrow: string;
    moodRating: number | null;
    energyRating: number | null;
  }): Promise<boolean> {
    if (ritualBusy) return false;
    const existing = journalSnapshot.todayEntry;
    const today = initialSnapshot.reflection.today;
    const nextInput = {
      date: today,
      body: existing?.body ?? "",
      moodRating: payload.moodRating,
      energyRating: payload.energyRating,
      win: payload.win,
      challenge: existing?.challenge ?? "",
      lesson: existing?.lesson ?? "",
      tomorrow: payload.tomorrow,
      gratitude: existing?.gratitude ?? "",
      tags: existing?.tags ?? [],
      mode: existing?.mode ?? ("quick" as const),
      expectedVersion: existing?.version ?? 0,
    };
    setRitualBusy(true);
    try {
      if (cloudMode) {
        const result = await saveDailyReflection(nextInput);
        if (!result.ok || !result.saved) {
          setNotice(result.message);
          return false;
        }
        setJournalTodayOverride({
          id: result.saved.id,
          date: today,
          body: nextInput.body,
          moodRating: nextInput.moodRating,
          energyRating: nextInput.energyRating,
          win: nextInput.win,
          challenge: nextInput.challenge,
          lesson: nextInput.lesson,
          tomorrow: nextInput.tomorrow,
          gratitude: nextInput.gratitude,
          tags: nextInput.tags,
          mode: nextInput.mode,
          version: result.saved.version,
          updatedAt: result.saved.updatedAt,
        });
      } else {
        setJournalTodayOverride({
          id: existing?.id ?? `preview-reflection-${today}`,
          date: today,
          body: nextInput.body,
          moodRating: nextInput.moodRating,
          energyRating: nextInput.energyRating,
          win: nextInput.win,
          challenge: nextInput.challenge,
          lesson: nextInput.lesson,
          tomorrow: nextInput.tomorrow,
          gratitude: nextInput.gratitude,
          tags: nextInput.tags,
          mode: nextInput.mode,
          version: (existing?.version ?? 0) + 1,
          updatedAt: new Date().toISOString(),
        });
      }
      play("focusComplete");
      setNotice("Day closed gently. Rest easy.");
      return true;
    } finally {
      setRitualBusy(false);
    }
  }

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    const supabase = createClient();
    const { error } = await supabase.auth.signOut();

    if (error) {
      setNotice("We could not sign you out. Please try again.");
      setSigningOut(false);
      return;
    }

    router.replace("/login");
    router.refresh();
  }

  async function submitCapture(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = captureText.trim();
    if (!text || saving) return;
    const today = initialSnapshot.reflection.today;
    const parsed = parseSmartCapture(text, today, initialSnapshot.money.currency);
    const kind = captureOverride === "auto" ? parsed.kind : captureOverride;
    setSaving(true);
    try {
      if (kind === "shopping") {
        if (cloudMode) {
          const result = await createShoppingItem({ name: parsed.cleanTitle, quantity: parsed.quantity, category: "Groceries" });
          setNotice(result.message);
          if (!result.ok) return;
          router.refresh();
        } else {
          setNotice(`Added "${parsed.cleanTitle}"${parsed.quantity ? ` (${parsed.quantity})` : ""} to Shopping in this preview.`);
        }
        setCaptureText("");
        closeCaptureModal();
        play("capture");
        return;
      }
      if ((kind === "expense" || kind === "income") && parsed.amount !== null) {
        if (cloudMode) {
          const result = await createMoneyTransaction({
            date: today,
            direction: kind,
            amount: parsed.amount,
            currency: parsed.currency,
            category: kind === "income" ? "Income" : "General",
            merchant: parsed.cleanTitle,
            note: "",
            budgetId: null,
          });
          setNotice(result.message);
          if (!result.ok) return;
          router.refresh();
        } else {
          setNotice(`Recorded ${kind === "income" ? "+" : "−"}${parsed.amount} ${parsed.currency} (${parsed.cleanTitle}) in this preview.`);
        }
        setCaptureText("");
        closeCaptureModal();
        play("capture");
        return;
      }
      if (kind === "learning") {
        if (cloudMode) {
          const result = await createLearningItem({
            title: parsed.cleanTitle,
            itemType: parsed.url ? "article" : "book",
            creator: "",
            url: parsed.url,
            progressTotal: null,
          });
          setNotice(result.message);
          if (!result.ok) return;
          router.refresh();
        } else {
          setNotice(`Saved "${parsed.cleanTitle}" to Learning in this preview.`);
        }
        setCaptureText("");
        closeCaptureModal();
        play("capture");
        return;
      }
      if (kind === "task") {
        const scheduledTarget = parsed.targetDate && parsed.targetDate !== today ? parsed.targetDate : null;
        if (cloudMode) {
          const result = await saveTodayTask({
            title: parsed.cleanTitle,
            nextAction: "Start the first visible step",
            estimateMinutes: parsed.estimateMinutes,
            energy: parsed.energy,
          });
          setNotice(result.message);
          if (!result.ok || !result.task) return;
          const created = result.task as Priority;
          if (scheduledTarget) {
            const moved = await rescheduleWeekTask({ id: created.id, scheduledFor: scheduledTarget });
            if (moved.ok) {
              setWeek((current) => addTaskToWeek(current, { ...created, scheduledFor: scheduledTarget }));
              setNotice(`Scheduled "${created.title}" for ${parsed.targetDateLabel ?? scheduledTarget}.`);
            } else {
              setPriorities((items) => [...items, created]);
              const loadedToday = week.days.find((day) => day.isToday)?.date ?? null;
              setWeek((current) => addTaskToWeek(current, { ...created, scheduledFor: loadedToday }));
            }
          } else {
            setPriorities((items) => [...items, created]);
            const loadedToday = week.days.find((day) => day.isToday)?.date ?? null;
            setWeek((current) => addTaskToWeek(current, { ...created, scheduledFor: loadedToday }));
          }
          router.refresh();
        } else {
          const task: Priority = {
            id: `preview-task-${Date.now()}`,
            title: parsed.cleanTitle,
            nextAction: "Start the first visible step",
            estimateMinutes: parsed.estimateMinutes,
            energy: parsed.energy,
            completed: false,
          };
          if (scheduledTarget) {
            setWeek((current) => addTaskToWeek(current, { ...task, scheduledFor: scheduledTarget }));
            setNotice(`Scheduled "${task.title}" for ${parsed.targetDateLabel ?? scheduledTarget} in this preview.`);
          } else {
            setPriorities((items) => [...items, task]);
            const loadedToday = week.days.find((day) => day.isToday)?.date ?? null;
            setWeek((current) => addTaskToWeek(current, { ...task, scheduledFor: loadedToday }));
            setNotice(`Added "${task.title}" to Today in this preview.`);
          }
        }
        setCaptureText("");
        closeCaptureModal();
        play("primary");
        return;
      }
      if (cloudMode) {
        const result = await captureInboxItem(text);
        setNotice(result.message);
        if (!result.ok) return;
        if (result.item) {
          setInboxItems((items) => [result.item as InboxItem, ...items]);
          setInboxCount((count) => count + 1);
        }
      } else {
        setInboxItems((items) => [{ id: `preview-inbox-${Date.now()}`, body: text, kind: "capture", createdAt: "Just now", createdAtIso: new Date().toISOString(), version: 1 }, ...items]);
        setInboxCount((count) => count + 1);
        setNotice("Captured safely. You can decide what it means later.");
      }
      setCaptureText("");
      closeCaptureModal();
      play("capture");
    } finally {
      setSaving(false);
    }
  }

  function openTaskComposer(item?: InboxItem, context?: { project: OutcomeProject; goalId: string }) {
    const today = week.days.find((day) => day.isToday)?.date ?? initialSnapshot.reflection.today;
    const suggestion = item
      ? suggestInboxRouting(item.body, item.createdAtIso ?? new Date().toISOString(), plannerTimezone, plannerCurrency)
      : null;
    setSourceInboxId(item?.id);
    setSourceProject(context?.project);
    setSourceGoalId(context?.goalId);
    setTaskTitle(suggestion?.title || item?.body.slice(0, 180) || (context ? `Next step: ${context.project.title}` : ""));
    setTaskNextAction(context?.project.desiredOutcome ?? "");
    setTaskEstimate(suggestion?.estimateMinutes ?? 25);
    setTaskEnergy(suggestion?.energy ?? "Medium");
    setTaskScheduledFor(suggestion?.targetDate ?? today);
    setTaskOpen(true);
  }

  async function submitTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!taskTitle.trim() || !taskNextAction.trim() || saving) return;
    const today = week.days.find((day) => day.isToday)?.date ?? initialSnapshot.reflection.today;
    const targetDate = sourceInboxId && taskScheduledFor ? taskScheduledFor : today;
    if (!cloudMode) {
      const task: Priority = { id: `preview-task-${Date.now()}`, title: taskTitle.trim(), nextAction: taskNextAction.trim(), estimateMinutes: taskEstimate, energy: taskEnergy, completed: false };
      if (targetDate === today) setPriorities((items) => [...items, task]);
      setWeek((current) => addTaskToWeek(current, { ...task, scheduledFor: targetDate }));
      if (sourceInboxId) {
        setInboxItems((items) => items.filter((item) => item.id !== sourceInboxId));
        setInboxCount((count) => Math.max(0, count - 1));
      }
      setTaskOpen(false); setActiveView(targetDate === today ? "today" : "week");
      play("primary");
      setNotice("Added in this preview. Cloud data was not changed.");
      return;
    }
    setSaving(true);
    const result = await saveTodayTask({
      title: taskTitle,
      nextAction: taskNextAction,
      estimateMinutes: taskEstimate,
      energy: taskEnergy,
      inboxId: sourceInboxId,
      projectId: sourceProject?.id,
      goalId: sourceGoalId,
      scheduledFor: sourceInboxId ? targetDate : undefined,
    });
    setSaving(false);
    setNotice(result.message);
    if (!result.ok || !result.task) return;
    if (targetDate === today) setPriorities((items) => [...items, result.task as Priority]);
    setWeek((current) => addTaskToWeek(current, { ...(result.task as Priority), scheduledFor: targetDate }));
    if (sourceInboxId) {
      setInboxItems((items) => items.filter((item) => item.id !== sourceInboxId));
      setInboxCount((count) => Math.max(0, count - 1));
    }
    setTaskOpen(false);
    play("primary");
    setActiveView(targetDate === today ? "today" : "week");
    router.refresh();
  }

  async function submitOutcome(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!goalTitle.trim() || saving) return;
    if (!cloudMode) {
      play("primary");
      setOutcomeOpen(false);
      setNotice("Outcome captured in this preview. Cloud data was not changed.");
      return;
    }
    setSaving(true);
    const result = await createOutcome({
      goalTitle,
      targetValue: targetValue ? Number(targetValue) : null,
      unit: targetUnit,
      targetDate: targetDate || null,
      projectTitle,
      desiredOutcome,
      milestoneTitle,
      milestoneDate: milestoneDate || null,
    });
    setSaving(false);
    setNotice(result.message);
    if (!result.ok) return;
    play("primary");
    setOutcomeOpen(false);
    setGoalTitle(""); setTargetValue(""); setTargetUnit(""); setTargetDate("");
    setProjectTitle(""); setDesiredOutcome(""); setMilestoneTitle(""); setMilestoneDate("");
    router.refresh();
  }

  async function toggleMilestone(id: string, previous: boolean) {
    if (saving) return;
    const completed = !previous;
    setMilestoneOverrides((current) => ({ ...current, [id]: completed }));
    play(completed ? "complete" : "uncomplete");
    if (!cloudMode) {
      setNotice(completed ? "Milestone completed in this preview." : "Milestone reopened in this preview.");
      return;
    }
    setSaving(true);
    const result = await saveMilestoneCompletion(id, completed);
    setSaving(false);
    setNotice(result.message);
    if (!result.ok) setMilestoneOverrides((current) => ({ ...current, [id]: previous }));
    else router.refresh();
  }

  async function submitRoutine(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!routineTitle.trim() || saving) return;
    if (!cloudMode) {
      play("primary");
      setRoutineOpen(false);
      setNotice("Routine created in this preview. Cloud data was not changed.");
      return;
    }
    setSaving(true);
    const result = await createRoutine({ title: routineTitle, minimumVersion, cadenceType, targetPerWeek });
    setSaving(false);
    setNotice(result.message);
    if (!result.ok) return;
    play("primary");
    setRoutineOpen(false);
    setRoutineTitle(""); setMinimumVersion(""); setCadenceType("daily"); setTargetPerWeek(7);
    router.refresh();
  }

  async function logRoutine(id: string, outcome: RoutineOutcome) {
    if (saving) return;
    const key = `${id}:${initialSnapshot.routines.today}`;
    const previous = routineOverrides[key];
    setRoutineOverrides((current) => ({ ...current, [key]: outcome }));
    play(outcome === "intentional_skip" ? "toggleOff" : "complete");
    if (!cloudMode) {
      setNotice(routineOutcomeLabel(outcome));
      return;
    }
    setSaving(true);
    const result = await saveRoutineLog({ id, date: initialSnapshot.routines.today, outcome, note: "" });
    setSaving(false);
    setNotice(result.message);
    if (!result.ok) setRoutineOverrides((current) => previous ? ({ ...current, [key]: previous }) : Object.fromEntries(Object.entries(current).filter(([itemKey]) => itemKey !== key)));
    else router.refresh();
  }

  async function submitLearningItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!learningTitle.trim() || saving) return;
    if (!cloudMode) {
      play("primary");
      setLearningOpen(false);
      setNotice("Resource saved in this preview. Cloud data was not changed.");
      return;
    }
    setSaving(true);
    const result = await createLearningItem({ title: learningTitle, itemType: learningType, creator: learningCreator, url: learningUrl, progressTotal: learningTotal ? Number(learningTotal) : null });
    setSaving(false);
    setNotice(result.message);
    if (!result.ok) return;
    play("primary");
    setLearningOpen(false);
    setLearningTitle(""); setLearningType("book"); setLearningCreator(""); setLearningUrl(""); setLearningTotal("");
    router.refresh();
  }

  async function updateLearning(item: LearningItem, progressValue: number, status: LearningStatus) {
    if (saving) return;
    const previous = learningOverrides[item.id];
    const nextValue = item.progressTotal === null ? Math.max(0, progressValue) : Math.min(item.progressTotal, Math.max(0, progressValue));
    setLearningOverrides((current) => ({ ...current, [item.id]: { progressValue: nextValue, status } }));
    if (!cloudMode) {
      setNotice(status === "completed" ? "Completed in this preview." : "Progress updated in this preview.");
      return;
    }
    setSaving(true);
    const result = await saveLearningProgress({ id: item.id, progressValue: nextValue, status });
    setSaving(false);
    setNotice(result.message);
    if (!result.ok) setLearningOverrides((current) => previous ? ({ ...current, [item.id]: previous }) : Object.fromEntries(Object.entries(current).filter(([id]) => id !== item.id)));
    else router.refresh();
  }

  async function submitLearningNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!noteItem || !learningNote.trim() || saving) return;
    if (!cloudMode) {
      setNoteItem(null); setLearningNote("");
      setNotice("Takeaway saved in this preview. Cloud data was not changed.");
      return;
    }
    setSaving(true);
    const result = await saveLearningNote({ id: noteItem.id, body: learningNote });
    setSaving(false);
    setNotice(result.message);
    if (!result.ok) return;
    setNoteItem(null); setLearningNote("");
    router.refresh();
  }

  async function submitMoneyItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!moneyName.trim() || !moneyAmount || Number(moneyAmount) <= 0 || saving) return;
    if (!cloudMode) {
      play("primary");
      setNotice(`${moneyKind === "transaction" ? "Transaction" : moneyKind === "budget" ? "Category guardrail" : "Recurring commitment"} saved in this preview.`);
      setMoneyOpen(false);
      return;
    }
    setSaving(true);
    const amount = Number(moneyAmount);
    const result = moneyKind === "transaction"
      ? await createMoneyTransaction({ date: moneyDate, direction: moneyDirection, amount, currency: moneyCurrency, category: moneyCategory, merchant: moneyName, note: moneyNote, budgetId: moneyBudgetId })
      : moneyKind === "budget"
        ? await createMoneyBudget({ name: moneyName, category: moneyCategory || moneyName, amount, currency: moneyCurrency, periodStart: `${moneyDate.slice(0, 7)}-01`, periodEnd: monthEndFor(moneyDate) })
        : await createMoneySubscription({ name: moneyName, amount, currency: moneyCurrency, cadence: moneyCadence, nextRenewalOn: moneyDate || null });
    setSaving(false);
    setNotice(result.message);
    if (!result.ok) return;
    play("primary");
    setMoneyOpen(false);
    setMoneyName(""); setMoneyAmount(""); setMoneyCategory(""); setMoneyNote(""); setMoneyBudgetId(null);
    router.refresh();
  }

  async function submitHealthItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const metric = initialSnapshot.health.metrics.find((item) => item.id === healthMetricId);
    if (healthKind === "entry" && (!metric || (metric.valueType !== "boolean" && !healthValue.trim()))) return;
    if ((healthKind === "metric" || healthKind === "activity") && !healthName.trim()) return;
    if (!cloudMode) {
      play("primary");
      setNotice(`${healthKind === "activity" ? "Activity" : healthKind === "metric" ? "Health signal" : "Check-in"} saved in this preview.`);
      setHealthOpen(false);
      return;
    }
    setSaving(true);
    const measuredAt = dateAtNoonIso(healthDate);
    const result = healthKind === "metric"
      ? await createHealthMetric({ name: healthName, unit: healthUnit, valueType: healthValueType })
      : healthKind === "activity"
        ? await logWorkout({ performedAt: measuredAt, activity: healthName, durationMinutes: healthDuration ? Number(healthDuration) : null, effort: healthEffort ? Number(healthEffort) : null, note: healthNote })
        : await logHealthMetric({ metricId: metric!.id, measuredAt, numericValue: metric!.valueType === "number" ? Number(healthValue) : null, textValue: metric!.valueType === "text" ? healthValue : null, booleanValue: metric!.valueType === "boolean" ? healthBoolean : null, note: healthNote });
    setSaving(false);
    setNotice(result.message);
    if (!result.ok) return;
    play("primary");
    setHealthOpen(false);
    setHealthName(""); setHealthUnit(""); setHealthValue(""); setHealthDuration(""); setHealthEffort(""); setHealthNote("");
    router.refresh();
  }

  async function submitLifestyleItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lifestyleTitle.trim() || saving) return;
    if (!cloudMode) {
      play("primary");
      setNotice(`${lifestyleKind === "shopping" ? "Shopping item" : lifestyleKind === "recipe" ? "Recipe" : "Watchlist item"} saved in this preview.`);
      setLifestyleOpen(false);
      return;
    }
    setSaving(true);
    const result = lifestyleKind === "shopping"
      ? await createShoppingItem({ name: lifestyleTitle, quantity: lifestyleDetail, category: lifestyleCategory || "Other" })
      : lifestyleKind === "recipe"
        ? await createRecipe({ title: lifestyleTitle, ingredients: lifestyleDetail.split("\n").map((item) => item.trim()).filter(Boolean), method: lifestyleMethod, sourceUrl: lifestyleUrl })
        : await createWatchItem({ title: lifestyleTitle, mediaType: watchMediaType, progressNote: lifestyleDetail });
    setSaving(false);
    setNotice(result.message);
    if (!result.ok) return;
    play("primary");
    setLifestyleOpen(false);
    setLifestyleTitle(""); setLifestyleDetail(""); setLifestyleCategory(""); setLifestyleMethod(""); setLifestyleUrl("");
    router.refresh();
  }

  async function toggleShopping(item: ShoppingItem) {
    if (saving) return;
    const previous = shoppingOverrides[item.id] ?? item.purchased;
    const purchased = !previous;
    setShoppingOverrides((current) => ({ ...current, [item.id]: purchased }));
    play(purchased ? "complete" : "uncomplete");
    setNotice(purchased ? "Picked up and checked off." : "Returned to the shopping list.");
    if (!cloudMode) return;
    setSaving(true);
    const result = await setShoppingPurchased(item.id, purchased);
    setSaving(false);
    setNotice(result.message);
    if (!result.ok) setShoppingOverrides((current) => ({ ...current, [item.id]: previous }));
    else router.refresh();
  }

  async function setWatchStatus(item: WatchItem, status: WatchStatus) {
    if (saving) return;
    const previous = watchOverrides[item.id] ?? item.status;
    setWatchOverrides((current) => ({ ...current, [item.id]: status }));
    setNotice(status === "completed" ? "Finished and filed away." : status === "watching" ? "Now watching. Continue whenever you feel like it." : "Saved for later.");
    if (!cloudMode) return;
    setSaving(true);
    const result = await updateWatchStatus({ id: item.id, status, progressNote: item.progressNote });
    setSaving(false);
    setNotice(result.message);
    if (!result.ok) setWatchOverrides((current) => ({ ...current, [item.id]: previous }));
    else router.refresh();
  }

  async function dismissInbox(id: string) {
    if (saving) return;
    play("toggleOff");
    if (!cloudMode) {
      setInboxItems((items) => items.filter((item) => item.id !== id));
      setInboxCount((count) => Math.max(0, count - 1));
      setNotice("Removed from the preview Inbox. Cloud data was not changed.");
      return;
    }
    setSaving(true);
    const result = await dismissInboxItem(id);
    setSaving(false);
    setNotice(result.message);
    if (result.ok) {
      setInboxItems((items) => items.filter((item) => item.id !== id));
      setInboxCount((count) => Math.max(0, count - 1));
    }
  }

  async function rescheduleTask(task: WeekTask, scheduledFor: string | null) {
    if (saving || task.scheduledFor === scheduledFor) return;
    const previousDate = task.scheduledFor;
    setSaving(true);
    setWeek((current) => moveWeekTask(current, task.id, scheduledFor));
    const today = week.days.find((day) => day.isToday)?.date;
    if (previousDate === today && scheduledFor !== today) setPriorities((items) => items.filter((item) => item.id !== task.id));
    if (scheduledFor === today && previousDate !== today) setPriorities((items) => items.some((item) => item.id === task.id) ? items : [...items, task]);
    if (cloudMode) {
      try {
        const result = await rescheduleWeekTask({ id: task.id, scheduledFor });
        setNotice(result.message);
        if (result.ok) return setSaving(false);
      } catch {
        setNotice("The connection was interrupted. Your previous schedule was restored.");
      }
      {
        setWeek((current) => moveWeekTask(current, task.id, previousDate));
        if (previousDate === today) setPriorities((items) => items.some((item) => item.id === task.id) ? items : [...items, task]);
        if (scheduledFor === today && previousDate !== today) setPriorities((items) => items.filter((item) => item.id !== task.id));
      }
    } else {
      setNotice(scheduledFor ? "Task moved. Your week has been adjusted." : "Task returned to the backlog.");
    }
    setSaving(false);
  }

  async function finishReview() {
    const outcomes = reviewOutcomes.map((value) => value.trim()).filter(Boolean);
    if (!outcomes.length || saving) {
      setNotice("Choose at least one clear outcome for next week.");
      return;
    }
    if (!cloudMode) {
      play("complete");
      setReviewCompleted(true);
      setNotice("Weekly review completed in this preview. Cloud data was not changed.");
      return;
    }
    const taskDecisions = initialSnapshot.review.openTasks.flatMap((task) => {
      const decision = reviewDecisions[task.id] ?? "keep";
      if (decision === "keep") return [];
      return [{ taskId: task.id, targetDate: decision === "next_week" ? initialSnapshot.review.nextWeekStart : null }];
    });
    setSaving(true);
    try {
      const result = await completeWeeklyReview({ weekStart: initialSnapshot.review.weekStart, win: reviewWin, reflection: reviewReflection, outcomes, intention: reviewIntention, taskDecisions, gtdChecklist });
      setNotice(result.message);
      if (result.ok) {
        play("complete");
        setReviewCompleted(true);
      }
    } catch {
      setNotice("The connection was interrupted. Nothing was changed—please try again.");
    }
    setSaving(false);
  }

  const pageTitle = {
    today: `Good morning, ${initialSnapshot.userName}`,
    inbox: "Clear the mental clutter",
    gtd: "Turn open loops into trusted choices",
    prioritize: "Choose what deserves your attention",
    focus: "Protect one clear stretch of attention",
    "time-blocks": "Give time a gentle shape",
    week: "Plan with room to breathe",
    review: "Close the week gently",
    outcomes: "Make progress visible",
    routines: "Build rhythms that bend",
    learning: "Turn curiosity into something useful",
    reflection: "Journal gently, without judging the day",
    money: "Know what is available without doing mental math",
    health: "Notice your health signals without pressure",
    lifestyle: "Make room for life outside the checklist",
  }[activeView];

  function renderSecondaryView() {
    if (activeView === "inbox") return <InboxView items={inboxItems} count={inboxCount} timezone={plannerTimezone} currency={plannerCurrency} saving={saving} onCreateTask={(item) => openTaskComposer(item)} onDismiss={(id) => void dismissInbox(id)} />;
    if (activeView === "gtd") return <GtdWorkspace key={gtdInboxRevision} initial={gtdInitial} timezone={plannerTimezone} currency={plannerCurrency} cloudMode={cloudMode} onNotice={setNotice} onInboxProcessed={(id)=>{setInboxItems((items)=>items.filter((item)=>item.id!==id));setInboxCount((count)=>Math.max(0,count-1));}} />;
    if (activeView === "prioritize") return <PrioritizeView initial={initialSnapshot.prioritization} cloudMode={cloudMode} onNotice={setNotice} onStartFocus={(taskId) => { setFocusTaskId(taskId); setActiveView("focus"); }} />;
    if (activeView === "focus") return <FocusSessionView focus={initialSnapshot.focus} tasks={initialSnapshot.prioritization.tasks} preselectedTaskId={focusTaskId} cloudMode={cloudMode} recommendedPreset={energyAdaptation.recommendedPreset} onParkThought={parkFocusThought} onNotice={setNotice} onReturnToday={() => setActiveView("today")} />;
    if (activeView === "time-blocks") return <TimeBlockingView initial={initialSnapshot.timeBlocking} tasks={initialSnapshot.prioritization.tasks} cloudMode={cloudMode} onNotice={setNotice} onStartFocus={(taskId) => { setFocusTaskId(taskId); setActiveView("focus"); }} />;
    if (activeView === "week") return <WeekView week={week} saving={saving} onMove={(task, date) => void rescheduleTask(task, date)} />;
    if (activeView === "review") return <ReviewView review={initialSnapshot.review} step={reviewStep} setStep={setReviewStep} win={reviewWin} setWin={setReviewWin} reflection={reviewReflection} setReflection={setReviewReflection} outcomes={reviewOutcomes} setOutcomes={setReviewOutcomes} intention={reviewIntention} setIntention={setReviewIntention} decisions={reviewDecisions} setDecisions={setReviewDecisions} checklist={gtdChecklist} setChecklist={setGtdChecklist} completed={reviewCompleted} saving={saving} onFinish={() => void finishReview()} />;
    if (activeView === "outcomes") return <OutcomesView outcomes={initialSnapshot.outcomes} milestoneOverrides={milestoneOverrides} saving={saving} onCreate={() => setOutcomeOpen(true)} onToggleMilestone={(id, completed) => void toggleMilestone(id, completed)} onNextAction={(project, goalId) => openTaskComposer(undefined, { project, goalId })} />;
    if (activeView === "routines") return <RoutinesView routines={initialSnapshot.routines} overrides={routineOverrides} saving={saving} onCreate={() => setRoutineOpen(true)} onLog={(id, outcome) => void logRoutine(id, outcome)} />;
    if (activeView === "learning") return <LearningView learning={initialSnapshot.learning} overrides={learningOverrides} saving={saving} onCreate={() => setLearningOpen(true)} onProgress={(item, value, status) => void updateLearning(item, value, status)} onNote={setNoteItem} />;
    if (activeView === "reflection") return <JournalWorkspace reflection={journalSnapshot} cloudMode={cloudMode} onEntryChange={setJournalTodayOverride} />;
    if (activeView === "money") return <MoneyView money={initialSnapshot.money} onAdd={(kind) => { setMoneyKind(kind); setMoneyOpen(true); }} />;
    if (activeView === "health") return <HealthView health={initialSnapshot.health} onAdd={(kind, metricId) => { setHealthKind(kind); if (metricId) setHealthMetricId(metricId); setHealthOpen(true); }} />;
    return <LifestyleView lifestyle={initialSnapshot.lifestyle} shoppingOverrides={shoppingOverrides} watchOverrides={watchOverrides} saving={saving} onAdd={(kind) => { setLifestyleKind(kind); setLifestyleOpen(true); }} onToggleShopping={(item) => void toggleShopping(item)} onWatchStatus={(item, status) => void setWatchStatus(item, status)} />;
  }

  return (
    <div className={`app-shell ${initialSnapshot.reducedMotion ? "reduce-motion" : ""}`}>
      <AmbientBackdrop focusActive={activeView === "focus"} />
      <a className="skip-link" href="#main-content">Skip to main content</a>

      <aside className="sidebar" aria-label="Primary navigation">
        <a className="brand" href="#today" aria-label="LIFE OS home">
          <BrandMark />
          <span><strong>LIFE OS</strong><small>Your calm personal operating system</small></span>
        </a>
        <nav className="desktop-nav" aria-label="Main views">
          <p className="nav-label">Workspace</p>
          {PRIMARY_ANCHORS.map((anchor) => {
            if (anchor.id === "life") {
              return (
                <div className="life-nav-group" key={anchor.id}>
                  <button
                    className={`nav-item nav-button ${activeAnchor === "life" ? "active" : ""}`}
                    type="button"
                    aria-expanded={lifeRailOpen}
                    aria-controls="life-hub-rail"
                    onClick={() => selectAnchor("life")}
                  >
                    <span className="nav-icon" aria-hidden="true"><LifeOsIcon name={anchor.icon} size={16} /></span>
                    {anchor.label}
                    <span className="nav-item-trailing">
                      {attentionSummary.byAnchor.life > 0 && (
                        <span
                          className={`nav-dot ${lifeHasUrgent ? "urgent" : ""}`}
                          role="img"
                          aria-label={`${attentionSummary.byAnchor.life} life hub ${attentionSummary.byAnchor.life === 1 ? "item needs" : "items need"} attention`}
                        />
                      )}
                      <svg className={`life-toggle-chevron ${lifeRailOpen ? "open" : ""}`} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </span>
                  </button>
                  <div id="life-hub-rail" className="life-hub-list" hidden={!lifeRailOpen}>
                    {LIFE_HUB_TABS.map((hub) => {
                      const hubAttention = attentionSummary.byView[hub.id] ?? 0;
                      return (
                        <button
                          key={hub.id}
                          type="button"
                          className={`life-hub-pill ${activeView === hub.id ? "active" : ""}`}
                          aria-current={activeView === hub.id ? "page" : undefined}
                          onClick={() => navigateTo(hub.id)}
                        >
                          <LifeOsIcon name={hub.icon} size={14} />
                          <span>{hub.label}</span>
                          {hubAttention > 0 && (
                            <span
                              className="nav-dot"
                              role="img"
                              aria-label={`${hub.label} has ${hubAttention} ${hubAttention === 1 ? "item" : "items"} awaiting attention`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            }

            const isActive = activeAnchor === anchor.id;
            return (
              <button
                key={anchor.id}
                className={`nav-item nav-button ${isActive ? "active" : ""}`}
                type="button"
                aria-current={isActive ? "page" : undefined}
                onClick={() => selectAnchor(anchor.id)}
              >
                <span className="nav-icon" aria-hidden="true"><LifeOsIcon name={anchor.icon} size={16} /></span>
                {anchor.label}
                {anchor.id === "today" && (
                  <span className="nav-count">{priorities.length - completed}</span>
                )}
                {anchor.id === "plan" && (inboxCount > 0 || attentionSummary.byAnchor.plan > 0) && (
                  <span className="nav-item-trailing">
                    {inboxCount > 0 && <span className="nav-count">{inboxCount}</span>}
                    {attentionSummary.byAnchor.plan > 0 && (
                      <span
                        className={`nav-dot ${planHasUrgent ? "urgent" : ""}`}
                        role="img"
                        aria-label={`${attentionSummary.byAnchor.plan} plan ${attentionSummary.byAnchor.plan === 1 ? "item needs" : "items need"} attention`}
                      />
                    )}
                  </span>
                )}
                {anchor.id === "focus" && focusRunning && (
                  <span className="nav-item-trailing">
                    <span className="nav-dot focus-live" role="img" aria-label="Focus session active" />
                  </span>
                )}
                {anchor.id === "reflect" && attentionSummary.byAnchor.reflect > 0 && (
                  <span className="nav-item-trailing">
                    <span
                      className="nav-dot soon"
                      role="img"
                      aria-label={`${attentionSummary.byAnchor.reflect} reflection ${attentionSummary.byAnchor.reflect === 1 ? "item awaits" : "items await"} attention`}
                    />
                  </span>
                )}
              </button>
            );
          })}
          <a className="nav-item sidebar-preferences" href="/app/preferences"><span className="nav-icon"><LifeOsIcon name="preferences" size={16} /></span>Preferences</a>
        </nav>
        <div className="sidebar-foot">
          <div className="energy-mini"><span>Today&apos;s capacity</span><strong>{capacity}%</strong></div>
          <div className="mini-progress" aria-hidden="true"><span style={{ width: `${capacity}%` }} /></div>
          <div className="sidebar-ritual-row">
            <button className="text-button" type="button" onClick={openFreshStart}>Start fresh</button>
            <button className="text-button" type="button" onClick={openShutdown}>Shut down</button>
          </div>
          {cloudMode && <button className="sign-out-button" type="button" disabled={signingOut} onClick={() => void handleSignOut()}>{signingOut ? "Signing out…" : "Sign out"}</button>}
          <nav className="app-policy-links" aria-label="Privacy and support"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/support">Support</a></nav>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">
              {activeView === "week" || activeView === "review"
                ? week.label
                : isPlanSubView(activeView)
                  ? `Plan · ${planViewLabels[activeView]}`
                  : initialSnapshot.dateLabel}
            </p>
            <h1>{pageTitle}</h1>
          </div>
          <div className="topbar-actions">
            <AppearanceControls />
            <button className="icon-button" type="button" aria-label="Search" onClick={() => { play("modalOpen"); setSearchOpen(true); }}><LifeOsIcon name="search" size={18} /></button>
            <button
              className={`attention-pill ${attentionSummary.topUrgency}`}
              type="button"
              aria-label={`Attention center: ${attentionSummary.pillLabel}`}
              onClick={() => { play("modalOpen"); setNotificationOpen(true); }}
            >
              {attentionSummary.topUrgency === "now" ? (
                <span className="attention-pill-dot" aria-hidden="true" />
              ) : (
                <LifeOsIcon name={attentionSummary.topUrgency === "clear" ? "check" : "attention"} size={15} />
              )}
              <span className="attention-pill-text">{attentionSummary.pillLabel}</span>
              {attentionSummary.total > 0 && (
                <span className="attention-pill-count" aria-hidden="true">
                  {attentionSummary.total > 9 ? "9+" : attentionSummary.total}
                </span>
              )}
            </button>
            <button className="capture-button" type="button" onClick={() => { play("modalOpen"); setCaptureOpen(true); }}><LifeOsIcon name="plus" size={16} /> <span>Quick capture</span></button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1}>
          {notice && <div className="notice" role="status">{notice}<button type="button" onClick={() => setNotice("")} aria-label="Dismiss message"><LifeOsIcon name="close" size={16} /></button></div>}
          {activeSubtabs.length > 0 && (
            <nav
              className="workspace-subtabs"
              aria-label={activeAnchor === "plan" ? "Plan views" : activeAnchor === "reflect" ? "Reflect views" : "Life hubs"}
            >
              {activeSubtabs.map((tab) => {
                const viewAttention = attentionSummary.byView[tab.id] ?? 0;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    className={`workspace-subtab ${activeView === tab.id ? "active" : ""}`}
                    aria-current={activeView === tab.id ? "page" : undefined}
                    onClick={() => navigateTo(tab.id)}
                  >
                    <LifeOsIcon name={tab.icon} size={15} />
                    <span>{tab.label}</span>
                    {tab.id === "inbox" && inboxCount > 0 && (
                      <span className="subtab-badge">{inboxCount}</span>
                    )}
                    {tab.id !== "inbox" && viewAttention > 0 && (
                      <span
                        className="nav-dot"
                        role="img"
                        aria-label={`${viewAttention} awaiting attention`}
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          )}
          <ViewTransition viewKey={activeView}>
          {activeView === "today" ? <>
          <section className="today-intro" id="today" aria-labelledby="today-heading">
            <div><p className="section-kicker">TODAY</p><h2 id="today-heading">Make the next step obvious.</h2><p className="section-copy">{energyAdaptation.headline}</p></div>
            <div className="today-controls">
              <div className="energy-dial" role="group" aria-label="Day energy level">
                {([
                  ["low", "Gentle"],
                  ["steady", "Steady"],
                  ["peak", "Deep"],
                ] as const).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    className={`energy-dial-btn ${mode} ${energyAdaptation.activeMode === mode ? "active" : ""}`}
                    aria-pressed={energyAdaptation.activeMode === mode}
                    onClick={() => {
                      play("toggleOn");
                      setSelectedEnergyMode(mode);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="energy-dial-reason">{energyAdaptation.inferenceReason}</p>
            </div>
          </section>

          {livingSignals.length > 0 && (
            <section className="living-signals" aria-label="Cross-hub living signals">
              {livingSignals.map((signal) => (
                <button
                  key={signal.id}
                  type="button"
                  className="living-signal-card"
                  onClick={() => navigateTo(signal.view)}
                >
                  <span className={`living-signal-icon ${signal.tone}`} aria-hidden="true">
                    <LifeOsIcon name={signal.icon} size={16} />
                  </span>
                  <span className="living-signal-copy">
                    <span>{signal.label}</span>
                    <strong>{signal.value}</strong>
                    <small>{signal.detail}</small>
                  </span>
                </button>
              ))}
            </section>
          )}

          <div className={`attention-grid ${initialSnapshot.guidedMode ? "" : "unguided"}`}>
            <section className="panel priority-panel" aria-labelledby="priorities-heading">
              <PanelHeading number="01" title={energyAdaptation.activeMode === "low" ? "Gentle priorities first" : energyAdaptation.activeMode === "peak" ? "Deep-focus priorities first" : "Your three priorities"} detail={`${completed} of ${priorities.length} complete`} />
              <div className="priority-list">
                {visiblePriorities.length ? visiblePriorities.map((priority) => (
                  <label className={`priority-item ${priority.completed ? "completed" : ""}`} key={priority.id}>
                    <input type="checkbox" checked={priority.completed} disabled={saving} onChange={() => void togglePriority(priority)} />
                    <span style={{ position: "relative", display: "inline-grid", placeItems: "center" }}>
                      <AnimatedCheckmark checked={priority.completed} />
                      <CelebrationBurst triggerKey={burstKeys[priority.id] ?? 0} />
                    </span>
                    <span className="priority-copy"><strong>{priority.title}</strong><small>{priority.nextAction} · {priority.estimateMinutes} min</small></span>
                    <EnergyTag level={priority.energy} />
                  </label>
                )) : <p className="empty-state">No priority is waiting right now. You can add one without changing the rest of your day.</p>}
              </div>
              <button className="add-priority-button" type="button" onClick={() => { play("modalOpen"); openTaskComposer(); }}><LifeOsIcon name="plus" size={14} /> Add a priority</button>
            </section>

            {initialSnapshot.guidedMode && <GlassSpotlightCard as="aside" className="now-panel" aria-labelledby="now-heading">
              <div className="time-orbit" aria-hidden="true"><span className="orbit-dot" /><span>NOW</span></div>
              <span className="energy-match-badge">
                <LifeOsIcon name="sparkle" size={13} />
                {energyAdaptation.recommendedPreset === "just_start"
                  ? "Recommended · 5 min start"
                  : energyAdaptation.recommendedPreset === "deep"
                    ? "Recommended · 45 min deep"
                    : "Recommended · 25 min focus"}
              </span>
              <p className="section-kicker light">NEXT CLEAR STEP</p>
              <h3 id="now-heading">{nextPriority ? nextPriority.title : "Your anchors are complete."}</h3>
              <p>{nextPriority?.nextAction ?? "Choose what would make the rest of today feel lighter."}</p>
              <button className="primary-button" type="button" onClick={() => { play("focusStart"); setFocusTaskId(nextPriority?.id ?? null); setActiveView("focus"); }}>Start focus <LifeOsIcon name="arrowRight" size={15} /></button>
              <dl className="now-meta">
                <div><dt>Estimated</dt><dd>{nextPriority ? `${nextPriority.estimateMinutes} min` : "Open"}</dd></div>
                <div><dt>Energy</dt><dd>{nextPriority?.energy ?? "Your choice"}</dd></div>
              </dl>
            </GlassSpotlightCard>}
          </div>

          <div className="day-grid">
            <section className="panel" aria-labelledby="schedule-heading">
              <PanelHeading number="02" title="Shape of the day" detail="Open week →" onDetailClick={() => navigateTo("week")} />
              <ol className="timeline">
                {initialSnapshot.schedule.map((item) => (
                  <li key={item.id}><time>{item.time}</time><span className={`timeline-dot ${item.tone}`} /><span><strong>{item.title}</strong><small>{item.detail}</small></span></li>
                ))}
              </ol>
            </section>
            <section className="panel capacity-panel" aria-labelledby="capacity-heading">
              <PanelHeading number="03" title="Capacity" detail="Room to adjust" />
              <div className="capacity-visual">
                <CapacityRingSvg percent={capacity} />
                <dl className="capacity-stats"><div><dt>Scheduled</dt><dd>{scheduledMinutes} min</dd></div><div><dt>Available</dt><dd>{initialSnapshot.availableMinutes} min</dd></div><div><dt>Unplanned</dt><dd>{Math.max(0, initialSnapshot.availableMinutes - scheduledMinutes)} min</dd></div></dl>
              </div>
              <p className="quiet-note">Enough structure to guide you, with space for interruptions.</p>
            </section>
          </div>

          {topAttentionItem && (
            <section className={`quick-triage-strip ${topAttentionItem.urgency}`} aria-label="Next item needing attention">
              <div className="quick-triage-copy">
                <span className="attention-icon" aria-hidden="true"><LifeOsIcon name={topAttentionItem.icon} size={16} /></span>
                <div>
                  <p className="section-kicker">{topAttentionItem.urgencyLabel}</p>
                  <strong>{topAttentionItem.title}</strong>
                  <p>{topAttentionItem.detail}</p>
                </div>
              </div>
              <div className="quick-triage-controls">
                <div className="quick-triage-actions">
                  {topAttentionItem.actions.slice(0, 3).map((action) => (
                    <button
                      key={action.id}
                      className={`triage-btn ${action.tone}`}
                      type="button"
                      disabled={triageBusyId === topAttentionItem.id}
                      onClick={() => void handleTriageAction(topAttentionItem, action)}
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
                <button
                  className="quick-triage-all"
                  type="button"
                  onClick={() => { play("modalOpen"); setNotificationOpen(true); }}
                >
                  {attentionItems.length > 1 ? `All ${attentionItems.length} →` : "Triage →"}
                </button>
              </div>
            </section>
          )}

          <TodayJournalCard reflection={journalSnapshot} cloudMode={cloudMode} onEntryChange={setJournalTodayOverride} onOpen={(entry) => { setJournalTodayOverride(entry); navigateTo("reflection"); }} />
          </> : renderSecondaryView()}
          </ViewTransition>
        </main>

        <nav className="mobile-nav" aria-label="Mobile navigation">
          <button
            className={`mobile-dock-item ${activeView === "today" ? "active" : ""}`}
            type="button"
            aria-current={activeView === "today" ? "page" : undefined}
            onClick={() => navigateTo("today")}
          >
            <LifeOsIcon name="today" size={20} />
            <span>Today</span>
          </button>
          <button
            className={`mobile-dock-item ${activeAnchor === "plan" ? "active" : ""}`}
            type="button"
            aria-current={activeAnchor === "plan" ? "page" : undefined}
            onClick={() => selectAnchor("plan")}
          >
            <LifeOsIcon name="inbox" size={20} />
            <span>Plan</span>
            {(attentionSummary.byAnchor.plan > 0 || inboxCount > 0) && (
              <span
                className={`mobile-dock-dot ${planHasUrgent ? "urgent" : ""}`}
                role="img"
                aria-label="Plan items waiting"
              />
            )}
          </button>
          <button
            className="mobile-capture-btn"
            type="button"
            aria-label="Quick capture"
            onClick={() => { play("modalOpen"); setMobileMoreOpen(false); setCaptureOpen(true); }}
          >
            <LifeOsIcon name="plus" size={20} />
            <span>Capture</span>
          </button>
          <button
            className={`mobile-dock-item ${activeView === "focus" ? "active" : ""}`}
            type="button"
            aria-current={activeView === "focus" ? "page" : undefined}
            onClick={() => navigateTo("focus")}
          >
            <LifeOsIcon name="focus" size={20} />
            <span>Focus</span>
            {focusRunning && (
              <span className="mobile-dock-dot focus-live" role="img" aria-label="Focus session active" />
            )}
          </button>
          <button
            className={`mobile-dock-item ${mobileMoreOpen || activeAnchor === "reflect" || activeAnchor === "life" ? "active" : ""}`}
            type="button"
            aria-expanded={mobileMoreOpen}
            aria-controls="mobile-more-sheet"
            onClick={() => {
              play(mobileMoreOpen ? "modalClose" : "modalOpen");
              setMobileMoreOpen((open) => !open);
            }}
          >
            <LifeOsIcon name="hubs" size={20} />
            <span>More</span>
            {attentionSummary.byAnchor.reflect + attentionSummary.byAnchor.life > 0 && (
              <span
                className={`mobile-dock-dot ${lifeHasUrgent ? "urgent" : ""}`}
                role="img"
                aria-label="More views need attention"
              />
            )}
          </button>
        </nav>

        {mobileMoreOpen && (
          <div
            className="mobile-more-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (event.currentTarget === event.target) {
                play("modalClose");
                setMobileMoreOpen(false);
              }
            }}
          >
            <section
              id="mobile-more-sheet"
              className="mobile-more-sheet"
              role="dialog"
              aria-modal="true"
              aria-labelledby="mobile-more-heading"
            >
              <div className="mobile-sheet-handle" aria-hidden="true" />
              <div className="mobile-sheet-head">
                <div>
                  <p className="section-kicker">WORKSPACE</p>
                  <h2 id="mobile-more-heading">More</h2>
                </div>
                <button
                  className="modal-close"
                  type="button"
                  aria-label="Close more menu"
                  onClick={() => { play("modalClose"); setMobileMoreOpen(false); }}
                >
                  <LifeOsIcon name="close" size={18} />
                </button>
              </div>

              <div className="mobile-sheet-section">
                <p className="mobile-sheet-label">Reflect</p>
                <div className="mobile-hub-grid">
                  {REFLECT_SUBTABS.map((tab) => {
                    const count = attentionSummary.byView[tab.id] ?? 0;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        className={`mobile-sheet-tile ${activeView === tab.id ? "active" : ""}`}
                        onClick={() => navigateTo(tab.id)}
                      >
                        <LifeOsIcon name={tab.icon} size={16} />
                        <span>{tab.label}</span>
                        {count > 0 && (
                          <span className="nav-dot" role="img" aria-label={`${count} awaiting attention`} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mobile-sheet-section">
                <p className="mobile-sheet-label">Life hubs</p>
                <div className="mobile-hub-grid">
                  {LIFE_HUB_TABS.map((hub) => {
                    const count = attentionSummary.byView[hub.id] ?? 0;
                    return (
                      <button
                        key={hub.id}
                        type="button"
                        className={`mobile-sheet-tile ${activeView === hub.id ? "active" : ""}`}
                        onClick={() => navigateTo(hub.id)}
                      >
                        <LifeOsIcon name={hub.icon} size={16} />
                        <span>{hub.label}</span>
                        {count > 0 && (
                          <span className="nav-dot" role="img" aria-label={`${count} awaiting attention`} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mobile-sheet-section">
                <p className="mobile-sheet-label">Quick actions</p>
                <div className="mobile-sheet-actions">
                  <button
                    type="button"
                    className="mobile-sheet-tile"
                    onClick={() => { setMobileMoreOpen(false); play("modalOpen"); setSearchOpen(true); }}
                  >
                    <LifeOsIcon name="search" size={16} />
                    <span>Search</span>
                  </button>
                  <button
                    type="button"
                    className="mobile-sheet-tile"
                    onClick={() => { setMobileMoreOpen(false); play("modalOpen"); setNotificationOpen(true); }}
                  >
                    <LifeOsIcon name="attention" size={16} />
                    <span>Attention ({attentionSummary.total})</span>
                  </button>
                  <a className="mobile-sheet-tile" href="/app/preferences" onClick={() => setMobileMoreOpen(false)}>
                    <LifeOsIcon name="preferences" size={16} />
                    <span>Preferences</span>
                  </a>
                  <button
                    type="button"
                    className="mobile-sheet-tile"
                    onClick={openFreshStart}
                  >
                    <LifeOsIcon name="energy" size={16} />
                    <span>Fresh start</span>
                  </button>
                  <button
                    type="button"
                    className="mobile-sheet-tile"
                    style={{ gridColumn: "1 / -1", justifyContent: "center" }}
                    onClick={openShutdown}
                  >
                    <LifeOsIcon name="moon" size={16} />
                    <span>Shut down</span>
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>

      <GlobalSearch
        snapshot={searchSnapshot}
        cloudMode={cloudMode}
        open={searchOpen}
        onOpen={() => { play("modalOpen"); setSearchOpen(true); }}
        onClose={() => setSearchOpen(false)}
        onNavigate={(view) => navigateTo(view)}
        onRunCommand={handleQuickCommand}
        onQuickCapture={(text) => {
          setCaptureText(text);
          setCaptureOverride("auto");
          setCaptureOpen(true);
        }}
      />

      <NotificationCenter
        items={attentionItems}
        summary={attentionSummary}
        open={notificationOpen}
        busyId={triageBusyId}
        snoozedCount={snoozedAttentionIds.length}
        onClose={() => setNotificationOpen(false)}
        onAction={(item, action) => void handleTriageAction(item, action)}
        onRestoreSnoozed={() => {
          setSnoozedAttentionIds([]);
          setNotice("Tucked-away reminders are back.");
        }}
      />

      <StartFreshModal
        open={freshStartOpen}
        priorities={priorities}
        tomorrowDate={tomorrowDate}
        busy={ritualBusy}
        onClose={() => setFreshStartOpen(false)}
        onApplyFreshStart={(moveIds, remainingMinutes) => void handleApplyFreshStart(moveIds, remainingMinutes)}
      />

      <ShutdownRitualModal
        open={shutdownOpen}
        summary={shutdownSummary}
        openPriorities={priorities.filter((item) => !item.completed)}
        tomorrowDate={tomorrowDate}
        existingEntry={journalSnapshot.todayEntry}
        busy={ritualBusy}
        onClose={() => setShutdownOpen(false)}
        onTaskAction={(priority, action) => void handleShutdownTaskAction(priority, action)}
        onCompleteShutdown={handleCompleteShutdown}
      />

      {captureOpen && (
        <div className="modal-layer" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) { play("modalClose"); closeCaptureModal(); } }}>
          <section className="capture-modal" role="dialog" aria-modal="true" aria-labelledby="capture-heading">
            <button className="modal-close" type="button" onClick={() => { play("modalClose"); closeCaptureModal(); }} aria-label="Close capture"><LifeOsIcon name="close" size={18} /></button>
            <p className="section-kicker">SMART QUICK CAPTURE</p>
            <h2 id="capture-heading">Get it out of your head.</h2>
            <p>Write naturally—tasks, shopping, spending, or links route automatically.</p>
            <div className="capture-intent-toggle" role="group" aria-label="Capture destination">
              {([
                ["auto", "Auto"],
                ["inbox", "Inbox"],
                ["task", "Task"],
              ] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={`capture-intent-btn ${captureOverride === mode ? "active" : ""}`}
                  aria-pressed={captureOverride === mode}
                  onClick={() => {
                    play("tap");
                    setCaptureOverride(mode);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <form onSubmit={submitCapture}>
              <label htmlFor="capture-text">What has your attention?</label>
              <textarea id="capture-text" autoFocus value={captureText} onChange={(event) => setCaptureText(event.target.value)} placeholder="Send deck tomorrow 30m #high · buy 2 bags oats · spent $18 lunch" rows={3} />
              <div className="smart-capture-preview" aria-live="polite">
                {captureText.trim() ? (
                  <div className="capture-chip-row">
                    {captureOverride !== "auto" && (
                      <span className="capture-chip neutral">Override: {captureOverride === "inbox" ? "Inbox" : "Task"}</span>
                    )}
                    {parsedCapture.chips.map((chip) => (
                      <span className={`capture-chip ${chip.tone}`} key={chip.id}>{chip.label}</span>
                    ))}
                  </div>
                ) : (
                  <p className="capture-hint">Try: &ldquo;Send deck tomorrow 30m #high&rdquo;, &ldquo;buy 2 bags oats&rdquo;, or &ldquo;spent $18 lunch&rdquo;.</p>
                )}
              </div>
              <div className="modal-actions">
                <button className="secondary-button" type="button" onClick={() => { play("modalClose"); closeCaptureModal(); }}>Cancel</button>
                <button className="primary-button compact" type="submit" disabled={saving}>
                  {saving ? "Saving…" : {
                    inbox: "Save to Inbox",
                    task: "Add task",
                    shopping: "Add to Shopping",
                    expense: "Record expense",
                    income: "Record income",
                    learning: "Save to Learning",
                  }[effectiveCaptureKind]}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {taskOpen && (
        <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setTaskOpen(false)}>
          <section className="capture-modal task-modal" role="dialog" aria-modal="true" aria-labelledby="task-heading">
            <button className="modal-close" type="button" onClick={() => setTaskOpen(false)} aria-label="Close task composer">×</button>
            <p className="section-kicker">{sourceInboxId ? "INBOX → TODAY" : sourceProject ? "OUTCOME → TODAY" : "A CLEAR NEXT STEP"}</p>
            <h2 id="task-heading">Make it easy to begin.</h2>
            <p>Keep the task visible, small, and realistic for your energy.</p>
            <form onSubmit={submitTask}>
              <label htmlFor="task-title">Task</label><input id="task-title" value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} required maxLength={180} />
              <label htmlFor="task-next">Smallest next action</label><input id="task-next" value={taskNextAction} onChange={(event) => setTaskNextAction(event.target.value)} required maxLength={500} placeholder="Open the document and write one sentence" />
              <div className="task-fields">
                <label>Time<select value={taskEstimate} onChange={(event) => setTaskEstimate(Number(event.target.value))}>{![5, 15, 25, 45, 60].includes(taskEstimate) && <option value={taskEstimate}>{taskEstimate} min</option>}<option value="5">5 min</option><option value="15">15 min</option><option value="25">25 min</option><option value="45">45 min</option><option value="60">60 min</option></select></label>
                <label>Energy<select value={taskEnergy} onChange={(event) => setTaskEnergy(event.target.value as EnergyLevel)}><option>Low</option><option>Medium</option><option>High</option></select></label>
                {sourceInboxId && <label>Schedule for<input type="date" value={taskScheduledFor} onChange={(event) => setTaskScheduledFor(event.target.value)} /></label>}
              </div>
              <div className="modal-actions"><button className="secondary-button" type="button" onClick={() => setTaskOpen(false)}>Cancel</button><button className="primary-button compact" type="submit" disabled={saving}>{saving ? "Saving…" : sourceInboxId && taskScheduledFor && taskScheduledFor !== (week.days.find((day) => day.isToday)?.date ?? initialSnapshot.reflection.today) ? "Schedule task" : "Add to Today"}</button></div>
            </form>
          </section>
        </div>
      )}

      {outcomeOpen && (
        <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setOutcomeOpen(false)}>
          <section className="capture-modal outcome-modal" role="dialog" aria-modal="true" aria-labelledby="outcome-modal-heading">
            <button className="modal-close" type="button" onClick={() => setOutcomeOpen(false)} aria-label="Close outcome composer">×</button>
            <p className="section-kicker">NEW OUTCOME</p>
            <h2 id="outcome-modal-heading">Name the result, then make it actionable.</h2>
            <p>Only the goal is required. Add one supporting project and milestone if that makes the path clearer.</p>
            <form onSubmit={submitOutcome}>
              <label htmlFor="goal-title">Goal</label><input id="goal-title" autoFocus value={goalTitle} onChange={(event) => setGoalTitle(event.target.value)} required maxLength={180} placeholder="Launch the first useful beta" />
              <div className="outcome-form-grid"><label>Target <span>optional</span><input type="number" min="0.01" step="any" value={targetValue} onChange={(event) => setTargetValue(event.target.value)} placeholder="100" /></label><label>Unit <span>optional</span><input value={targetUnit} onChange={(event) => setTargetUnit(event.target.value)} maxLength={40} placeholder="users, pages, sessions" /></label><label>Target date <span>optional</span><input type="date" value={targetDate} onChange={(event) => setTargetDate(event.target.value)} /></label></div>
              <div className="form-divider"><span>Supporting project</span></div>
              <label htmlFor="project-title">Project <span>optional</span></label><input id="project-title" value={projectTitle} onChange={(event) => setProjectTitle(event.target.value)} maxLength={180} placeholder="Build and test onboarding" />
              <label htmlFor="desired-outcome">What will done look like? <span>optional</span></label><input id="desired-outcome" value={desiredOutcome} onChange={(event) => setDesiredOutcome(event.target.value)} maxLength={500} placeholder="Five people complete onboarding without help" />
              <div className="outcome-form-grid milestone-fields"><label>First milestone <span>optional</span><input value={milestoneTitle} onChange={(event) => setMilestoneTitle(event.target.value)} maxLength={180} placeholder="Clickable onboarding ready" /></label><label>Milestone date <span>optional</span><input type="date" value={milestoneDate} onChange={(event) => setMilestoneDate(event.target.value)} /></label></div>
              <div className="modal-actions"><button className="secondary-button" type="button" onClick={() => setOutcomeOpen(false)}>Cancel</button><button className="primary-button compact" type="submit" disabled={saving}>{saving ? "Creating…" : "Create outcome"}</button></div>
            </form>
          </section>
        </div>
      )}

      {routineOpen && (
        <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setRoutineOpen(false)}>
          <section className="capture-modal routine-modal" role="dialog" aria-modal="true" aria-labelledby="routine-modal-heading">
            <button className="modal-close" type="button" onClick={() => setRoutineOpen(false)} aria-label="Close routine composer">×</button>
            <p className="section-kicker">NEW ROUTINE</p>
            <h2 id="routine-modal-heading">Design for the day that goes sideways.</h2>
            <p>The minimum version keeps the routine reachable when focus, time, or energy is low.</p>
            <form onSubmit={submitRoutine}>
              <label htmlFor="routine-title">Routine</label><input id="routine-title" autoFocus required maxLength={180} value={routineTitle} onChange={(event) => setRoutineTitle(event.target.value)} placeholder="Move my body" />
              <label htmlFor="minimum-version">Minimum version <span>recommended</span></label><input id="minimum-version" maxLength={300} value={minimumVersion} onChange={(event) => setMinimumVersion(event.target.value)} placeholder="Stretch for two minutes" />
              <div className="routine-form-grid"><label>Rhythm<select value={cadenceType} onChange={(event) => { const value = event.target.value as typeof cadenceType; setCadenceType(value); setTargetPerWeek(value === "daily" ? 7 : value === "weekdays" ? 5 : value === "weekly" ? 1 : 3); }}><option value="daily">Daily</option><option value="weekdays">Weekdays</option><option value="flexible">Flexible weekly target</option><option value="weekly">Once a week</option></select></label><label>Target days per week<input type="number" min="1" max="7" value={targetPerWeek} onChange={(event) => setTargetPerWeek(Number(event.target.value))} /></label></div>
              <p className="form-reassurance">Missing a day never resets your progress. The next check-in is always a fresh start.</p>
              <div className="modal-actions"><button className="secondary-button" type="button" onClick={() => setRoutineOpen(false)}>Cancel</button><button className="primary-button compact" type="submit" disabled={saving}>{saving ? "Creating…" : "Create routine"}</button></div>
            </form>
          </section>
        </div>
      )}

      {learningOpen && (
        <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setLearningOpen(false)}>
          <section className="capture-modal learning-modal" role="dialog" aria-modal="true" aria-labelledby="learning-modal-heading">
            <button className="modal-close" type="button" onClick={() => setLearningOpen(false)} aria-label="Close learning item composer">×</button>
            <p className="section-kicker">SAVE TO LEARNING</p>
            <h2 id="learning-modal-heading">Keep the resource. Release the pressure.</h2>
            <p>Save it now, decide when to start later. Only the title and format are required.</p>
            <form onSubmit={submitLearningItem}>
              <label htmlFor="learning-title">Title</label><input id="learning-title" autoFocus required maxLength={180} value={learningTitle} onChange={(event) => setLearningTitle(event.target.value)} placeholder="What do you want to learn from?" />
              <div className="learning-form-grid"><label>Format<select value={learningType} onChange={(event) => setLearningType(event.target.value as LearningItemType)}><option value="book">Book</option><option value="course">Course</option><option value="podcast">Podcast</option><option value="article">Article</option><option value="video">Video</option><option value="other">Other</option></select></label><label>Total units <span>optional</span><input type="number" min="1" step="any" value={learningTotal} onChange={(event) => setLearningTotal(event.target.value)} placeholder="Pages, lessons, episodes" /></label></div>
              <label htmlFor="learning-creator">Creator or source <span>optional</span></label><input id="learning-creator" maxLength={180} value={learningCreator} onChange={(event) => setLearningCreator(event.target.value)} placeholder="Author, instructor, publication" />
              <label htmlFor="learning-url">Link <span>optional</span></label><input id="learning-url" type="url" maxLength={2000} value={learningUrl} onChange={(event) => setLearningUrl(event.target.value)} placeholder="https://" />
              <p className="form-reassurance">Saved does not mean scheduled. Your learning queue is a menu, not an obligation.</p>
              <div className="modal-actions"><button className="secondary-button" type="button" onClick={() => setLearningOpen(false)}>Cancel</button><button className="primary-button compact" type="submit" disabled={saving}>{saving ? "Saving…" : "Save resource"}</button></div>
            </form>
          </section>
        </div>
      )}

      {noteItem && (
        <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setNoteItem(null)}>
          <section className="capture-modal learning-note-modal" role="dialog" aria-modal="true" aria-labelledby="learning-note-heading">
            <button className="modal-close" type="button" onClick={() => setNoteItem(null)} aria-label="Close takeaway composer">×</button>
            <p className="section-kicker">ONE USEFUL IDEA</p>
            <h2 id="learning-note-heading">What is worth keeping?</h2>
            <p>From <strong>{noteItem.title}</strong>. One sentence is enough.</p>
            <form onSubmit={submitLearningNote}><label htmlFor="learning-note">Takeaway</label><textarea id="learning-note" autoFocus required rows={5} maxLength={5000} value={learningNote} onChange={(event) => setLearningNote(event.target.value)} placeholder="The idea I want to remember is…" /><div className="modal-actions"><button className="secondary-button" type="button" onClick={() => setNoteItem(null)}>Cancel</button><button className="primary-button compact" type="submit" disabled={saving}>{saving ? "Saving…" : "Save takeaway"}</button></div></form>
          </section>
        </div>
      )}

      {moneyOpen && (
        <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setMoneyOpen(false)}>
          <section className="capture-modal money-modal" role="dialog" aria-modal="true" aria-labelledby="money-modal-heading">
            <button className="modal-close" type="button" onClick={() => setMoneyOpen(false)} aria-label="Close money composer">×</button>
            <p className="section-kicker">MONEY CAPTURE</p>
            <h2 id="money-modal-heading">Make one number visible.</h2>
            <p>Record the fact now. You can refine categories later.</p>
            <div className="money-kind-tabs" role="group" aria-label="Money item type"><button className={moneyKind === "transaction" ? "selected" : ""} type="button" onClick={() => setMoneyKind("transaction")}>Transaction</button><button className={moneyKind === "budget" ? "selected" : ""} type="button" onClick={() => setMoneyKind("budget")}>Guardrail</button><button className={moneyKind === "subscription" ? "selected" : ""} type="button" onClick={() => setMoneyKind("subscription")}>Recurring</button></div>
            <form onSubmit={submitMoneyItem}>
              {moneyKind === "transaction" && <div className="money-direction" role="group" aria-label="Transaction direction"><button className={moneyDirection === "expense" ? "selected" : ""} type="button" onClick={() => setMoneyDirection("expense")}>Expense</button><button className={moneyDirection === "income" ? "selected" : ""} type="button" onClick={() => setMoneyDirection("income")}>Income</button></div>}
              <label htmlFor="money-name">{moneyKind === "transaction" ? "Merchant or description" : moneyKind === "budget" ? "Guardrail name" : "Service or commitment"}</label><input id="money-name" autoFocus required maxLength={180} value={moneyName} onChange={(event) => setMoneyName(event.target.value)} placeholder={moneyKind === "transaction" ? "Groceries" : moneyKind === "budget" ? "Food and groceries" : "Cloud storage"} />
              <div className="money-form-grid"><label>Amount<input type="number" min="0.01" step="0.01" required value={moneyAmount} onChange={(event) => setMoneyAmount(event.target.value)} placeholder="0.00" /></label><label>Currency<input required maxLength={3} value={moneyCurrency} onChange={(event) => setMoneyCurrency(event.target.value.toUpperCase())} placeholder="USD" /></label><label>{moneyKind === "transaction" ? "Date" : moneyKind === "budget" ? "Month" : "Next renewal"}<input type="date" required={moneyKind !== "subscription"} value={moneyDate} onChange={(event) => setMoneyDate(event.target.value)} /></label></div>
              {moneyKind === "transaction" && <><div className="money-form-grid"><label>Category <span>optional</span><input maxLength={80} value={moneyCategory} onChange={(event) => setMoneyCategory(event.target.value)} placeholder="Food" /></label><label>Guardrail <span>optional</span><select value={moneyBudgetId ?? ""} onChange={(event) => setMoneyBudgetId(event.target.value || null)}><option value="">No guardrail</option>{initialSnapshot.money.budgets.map((budget) => <option value={budget.id} key={budget.id}>{budget.name}</option>)}</select></label></div><label>Note <span>optional</span><input maxLength={1000} value={moneyNote} onChange={(event) => setMoneyNote(event.target.value)} placeholder="Anything useful to remember" /></label></>}
              {moneyKind === "budget" && <label>Category<input required maxLength={80} value={moneyCategory} onChange={(event) => setMoneyCategory(event.target.value)} placeholder="Food" /></label>}
              {moneyKind === "subscription" && <label>Cadence<select value={moneyCadence} onChange={(event) => setMoneyCadence(event.target.value as typeof moneyCadence)}><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option><option value="custom">Custom</option></select></label>}
              <p className="form-reassurance">This is a visibility tool, not a judgment system.</p>
              <div className="modal-actions"><button className="secondary-button" type="button" onClick={() => setMoneyOpen(false)}>Cancel</button><button className="primary-button compact" type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</button></div>
            </form>
          </section>
        </div>
      )}

      {healthOpen && (
        <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setHealthOpen(false)}>
          <section className="capture-modal health-modal" role="dialog" aria-modal="true" aria-labelledby="health-modal-heading">
            <button className="modal-close" type="button" onClick={() => setHealthOpen(false)} aria-label="Close health composer">×</button>
            <p className="section-kicker">HEALTH CHECK-IN</p><h2 id="health-modal-heading">Record one useful signal.</h2><p>Keep it factual and lightweight. This planner does not interpret medical meaning.</p>
            <div className="health-kind-tabs" role="group" aria-label="Health item type"><button className={healthKind === "entry" ? "selected" : ""} type="button" onClick={() => setHealthKind("entry")}>Log signal</button><button className={healthKind === "activity" ? "selected" : ""} type="button" onClick={() => setHealthKind("activity")}>Movement</button><button className={healthKind === "metric" ? "selected" : ""} type="button" onClick={() => setHealthKind("metric")}>New signal</button></div>
            <form onSubmit={submitHealthItem}>
              {healthKind === "entry" && <><label>Signal<select value={healthMetricId} onChange={(event) => setHealthMetricId(event.target.value)} required><option value="" disabled>Choose a signal</option>{initialSnapshot.health.metrics.map((metric) => <option value={metric.id} key={metric.id}>{metric.name}</option>)}</select></label>{selectedHealthMetric?.valueType === "boolean" ? <div className="health-boolean" role="group" aria-label={`${selectedHealthMetric.name} value`}><button className={!healthBoolean ? "selected" : ""} type="button" onClick={() => setHealthBoolean(false)}>No</button><button className={healthBoolean ? "selected" : ""} type="button" onClick={() => setHealthBoolean(true)}>Yes</button></div> : <label>Value<input required value={healthValue} type={selectedHealthMetric?.valueType === "number" ? "number" : "text"} step="any" maxLength={500} onChange={(event) => setHealthValue(event.target.value)} placeholder={selectedHealthMetric?.unit || "How was it?"} /></label>}</>}
              {healthKind === "metric" && <><label>Signal name<input autoFocus required maxLength={180} value={healthName} onChange={(event) => setHealthName(event.target.value)} placeholder="Sleep duration" /></label><div className="health-form-grid"><label>Value type<select value={healthValueType} onChange={(event) => setHealthValueType(event.target.value as HealthMetricValueType)}><option value="number">Number</option><option value="text">Short note</option><option value="boolean">Yes / no</option></select></label><label>Unit <span>optional</span><input maxLength={40} value={healthUnit} onChange={(event) => setHealthUnit(event.target.value)} placeholder="hours, bpm, / 5" /></label></div></>}
              {healthKind === "activity" && <><label>Activity<input autoFocus required maxLength={180} value={healthName} onChange={(event) => setHealthName(event.target.value)} placeholder="Walk, mobility, strength…" /></label><div className="health-form-grid"><label>Minutes <span>optional</span><input type="number" min="1" max="1440" value={healthDuration} onChange={(event) => setHealthDuration(event.target.value)} /></label><label>Effort / 10 <span>optional</span><input type="number" min="1" max="10" value={healthEffort} onChange={(event) => setHealthEffort(event.target.value)} /></label></div></>}
              {healthKind !== "metric" && <><label>Date<input type="date" required value={healthDate} onChange={(event) => setHealthDate(event.target.value)} /></label><label>Note <span>optional</span><input maxLength={1000} value={healthNote} onChange={(event) => setHealthNote(event.target.value)} placeholder="Context you may want later" /></label></>}
              <p className="form-reassurance">For personal organization only—not diagnosis, treatment, or emergency care.</p><div className="modal-actions"><button className="secondary-button" type="button" onClick={() => setHealthOpen(false)}>Cancel</button><button className="primary-button compact" type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</button></div>
            </form>
          </section>
        </div>
      )}

      {lifestyleOpen && (
        <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setLifestyleOpen(false)}>
          <section className="capture-modal lifestyle-modal" role="dialog" aria-modal="true" aria-labelledby="lifestyle-modal-heading">
            <button className="modal-close" type="button" onClick={() => setLifestyleOpen(false)} aria-label="Close lifestyle composer">×</button>
            <p className="section-kicker">LIFESTYLE CAPTURE</p><h2 id="lifestyle-modal-heading">Save it without scheduling it.</h2><p>Shopping, food ideas, and things to watch can live here without becoming another backlog.</p>
            <div className="lifestyle-kind-tabs" role="group" aria-label="Lifestyle item type"><button className={lifestyleKind === "shopping" ? "selected" : ""} type="button" onClick={() => setLifestyleKind("shopping")}>Shopping</button><button className={lifestyleKind === "recipe" ? "selected" : ""} type="button" onClick={() => setLifestyleKind("recipe")}>Recipe</button><button className={lifestyleKind === "watch" ? "selected" : ""} type="button" onClick={() => setLifestyleKind("watch")}>Watchlist</button></div>
            <form onSubmit={submitLifestyleItem}>
              <label htmlFor="lifestyle-title">{lifestyleKind === "shopping" ? "Item" : "Title"}<input id="lifestyle-title" autoFocus required maxLength={180} value={lifestyleTitle} onChange={(event) => setLifestyleTitle(event.target.value)} placeholder={lifestyleKind === "shopping" ? "Rolled oats" : lifestyleKind === "recipe" ? "Easy weeknight dinner" : "Film or series title"} /></label>
              {lifestyleKind === "shopping" && <div className="lifestyle-form-grid"><label>Quantity <span>optional</span><input maxLength={80} value={lifestyleDetail} onChange={(event) => setLifestyleDetail(event.target.value)} placeholder="2 bags" /></label><label>Category <span>optional</span><input maxLength={80} value={lifestyleCategory} onChange={(event) => setLifestyleCategory(event.target.value)} placeholder="Produce" /></label></div>}
              {lifestyleKind === "recipe" && <><label>Ingredients <span>one per line</span><textarea rows={4} value={lifestyleDetail} onChange={(event) => setLifestyleDetail(event.target.value)} placeholder={"Chicken\nLemon\nPotatoes"} /></label><label>Method <span>optional</span><textarea rows={3} maxLength={10000} value={lifestyleMethod} onChange={(event) => setLifestyleMethod(event.target.value)} placeholder="The short version is enough." /></label><label>Source link <span>optional</span><input type="url" maxLength={2000} value={lifestyleUrl} onChange={(event) => setLifestyleUrl(event.target.value)} placeholder="https://" /></label></>}
              {lifestyleKind === "watch" && <><div className="lifestyle-form-grid"><label>Format<select value={watchMediaType} onChange={(event) => setWatchMediaType(event.target.value as WatchMediaType)}><option value="film">Film</option><option value="series">Series</option><option value="documentary">Documentary</option><option value="video">Video</option><option value="other">Other</option></select></label><label>Note <span>optional</span><input maxLength={500} value={lifestyleDetail} onChange={(event) => setLifestyleDetail(event.target.value)} placeholder="Why it caught your attention" /></label></div></>}
              <p className="form-reassurance">Saved is not scheduled. Return when it is useful or enjoyable.</p><div className="modal-actions"><button className="secondary-button" type="button" onClick={() => setLifestyleOpen(false)}>Cancel</button><button className="primary-button compact" type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</button></div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

function LifestyleView({ lifestyle, shoppingOverrides, watchOverrides, saving, onAdd, onToggleShopping, onWatchStatus }: {
  lifestyle: LifestyleSnapshot;
  shoppingOverrides: Record<string, boolean>;
  watchOverrides: Record<string, WatchStatus>;
  saving: boolean;
  onAdd: (kind: "shopping" | "recipe" | "watch") => void;
  onToggleShopping: (item: ShoppingItem) => void;
  onWatchStatus: (item: WatchItem, status: WatchStatus) => void;
}) {
  const openShopping = lifestyle.shoppingItems.filter((item) => !(shoppingOverrides[item.id] ?? item.purchased));
  const purchased = lifestyle.shoppingItems.filter((item) => shoppingOverrides[item.id] ?? item.purchased);
  const watching = lifestyle.watchItems.filter((item) => (watchOverrides[item.id] ?? item.status) === "watching");
  const saved = lifestyle.watchItems.filter((item) => ["saved", "released"].includes(watchOverrides[item.id] ?? item.status));
  return <section className="lifestyle-view" aria-labelledby="lifestyle-view-heading">
    <div className="lifestyle-hero"><div><p className="section-kicker">LIFESTYLE</p><h2 id="lifestyle-view-heading">Keep everyday life close and uncomplicated.</h2><p>A shared home for what to buy, what to cook, and what might make a free evening feel good.</p></div><button className="primary-button" type="button" onClick={() => onAdd("shopping")}>＋ Add something</button></div>
    <div className="lifestyle-summary" aria-label="Lifestyle summary"><article><span>✓</span><div><strong>{openShopping.length}</strong><small>shopping items open</small></div></article><article><span>⌑</span><div><strong>{lifestyle.recipes.length}</strong><small>recipes kept</small></div></article><article><span>▶</span><div><strong>{watching.length}</strong><small>watching now</small></div></article><article><span>＋</span><div><strong>{saved.length}</strong><small>saved for later</small></div></article></div>
    <div className="lifestyle-grid">
      <section className="shopping-panel" aria-labelledby="shopping-heading"><div className="lifestyle-section-head"><div><p className="section-kicker">SHOPPING</p><h3 id="shopping-heading">A list that clears itself</h3></div><button type="button" onClick={() => onAdd("shopping")}>＋ Add</button></div>{openShopping.length ? <div className="shopping-groups">{Array.from(new Set(openShopping.map((item) => item.category))).map((category) => <div key={category}><p>{category.toUpperCase()}</p>{openShopping.filter((item) => item.category === category).map((item) => <label key={item.id}><input type="checkbox" disabled={saving} checked={false} onChange={() => onToggleShopping(item)} /><span aria-hidden="true" /><strong>{item.name}</strong><small>{item.quantity}</small></label>)}</div>)}</div> : <p className="lifestyle-empty-copy">Nothing waiting. Add the next thing you remember.</p>}{purchased.length > 0 && <details className="shopping-complete"><summary>{purchased.length} picked up</summary>{purchased.map((item) => <label key={item.id}><input type="checkbox" disabled={saving} checked onChange={() => onToggleShopping(item)} /><span aria-hidden="true">✓</span><strong>{item.name}</strong></label>)}</details>}</section>
      <section className="recipe-panel" aria-labelledby="recipe-heading"><div className="lifestyle-section-head"><div><p className="section-kicker">RECIPES</p><h3 id="recipe-heading">Ideas for when food is the question</h3></div><button type="button" onClick={() => onAdd("recipe")}>＋ Save</button></div>{lifestyle.recipes.length ? <div className="recipe-list">{lifestyle.recipes.map((recipe) => <article key={recipe.id}><div className="recipe-art" aria-hidden="true">{recipe.favorite ? "★" : "⌑"}</div><div><strong>{recipe.title}</strong><small>{recipe.ingredients.length} ingredients{recipe.method ? " · method saved" : ""}</small><p>{recipe.ingredients.slice(0, 4).join(" · ") || "Add ingredients when useful"}</p></div>{recipe.sourceUrl && <a href={recipe.sourceUrl} target="_blank" rel="noreferrer" aria-label={`Open source for ${recipe.title}`}>↗</a>}</article>)}</div> : <p className="lifestyle-empty-copy">Save the meals you actually want to make again.</p>}</section>
      <section className="watch-panel" aria-labelledby="watch-heading"><div className="lifestyle-section-head"><div><p className="section-kicker">WATCHLIST</p><h3 id="watch-heading">Pick by mood, not obligation</h3></div><button type="button" onClick={() => onAdd("watch")}>＋ Save</button></div>{watching.map((item) => <article className="watching-card" key={item.id}><span>NOW WATCHING · {item.mediaType.toUpperCase()}</span><strong>{item.title}</strong><p>{item.progressNote || "Continue whenever it sounds good."}</p><button type="button" disabled={saving} onClick={() => onWatchStatus(item, "completed")}>Mark finished</button></article>)}<div className="watch-saved">{saved.map((item) => <article key={item.id}><span>▷</span><div><strong>{item.title}</strong><small>{item.mediaType}{item.progressNote ? ` · ${item.progressNote}` : ""}</small></div><button type="button" disabled={saving} onClick={() => onWatchStatus(item, "watching")}>Start</button></article>)}</div>{!watching.length && !saved.length && <p className="lifestyle-empty-copy">Your list is open for the next recommendation worth keeping.</p>}</section>
    </div>
    <aside className="lifestyle-principle"><span aria-hidden="true">⌂</span><div><strong>Enjoyment does not need to become another productivity metric.</strong><p>Saved is not scheduled. These lists are here to reduce mental load—not create a new backlog.</p></div></aside>
  </section>;
}

function HealthView({ health, onAdd }: { health: HealthSnapshot; onAdd: (kind: "entry" | "metric" | "activity", metricId?: string) => void }) {
  return <section className="health-view" aria-labelledby="health-view-heading">
    <div className="health-hero"><div><p className="section-kicker">HEALTH</p><h2 id="health-view-heading">Notice signals. Support the next day.</h2><p>Track only what helps you understand energy, recovery, and movement—with no streaks and no medical interpretation.</p></div><button className="primary-button" type="button" onClick={() => onAdd("entry")}>＋ Log a signal</button></div>
    <div className="health-summary" aria-label="Health activity summary"><article><span>♥</span><div><strong>{health.metrics.length}</strong><small>signals observed</small></div></article><article><span>↗</span><div><strong>{health.signalsLogged}</strong><small>recent check-ins</small></div></article><article><span>◌</span><div><strong>{health.movementSessions}</strong><small>movement sessions</small></div></article><article><span>◷</span><div><strong>{health.movementMinutes}</strong><small>movement minutes</small></div></article></div>
    <div className="health-layout"><section className="signal-panel" aria-labelledby="signal-panel-heading"><div className="health-section-head"><div><p className="section-kicker">YOUR SIGNALS</p><h3 id="signal-panel-heading">What you are choosing to notice</h3></div><button type="button" onClick={() => onAdd("metric")}>＋ New signal</button></div>{health.metrics.length ? <div className="signal-grid">{health.metrics.map((metric) => { const latest = metric.entries[0]; const previous = metric.entries[1]; return <article key={metric.id}><header><div><strong>{metric.name}</strong><small>{latest ? formatHealthDate(latest.measuredAt) : "Not logged yet"}</small></div><button type="button" onClick={() => onAdd("entry", metric.id)}>＋ Log</button></header><div className="signal-value"><strong>{latest ? healthEntryValue(metric, latest) : "—"}</strong>{latest?.numericValue !== null && latest?.numericValue !== undefined && previous?.numericValue !== null && previous?.numericValue !== undefined && <span>{latest.numericValue > previous.numericValue ? "↑" : latest.numericValue < previous.numericValue ? "↓" : "→"} from prior</span>}</div>{latest?.note && <p>{latest.note}</p>}<div className="signal-dots">{metric.entries.slice(0, 7).reverse().map((entry) => <i style={{ height: `${healthSignalHeight(metric, entry)}%` }} title={healthEntryValue(metric, entry)} key={entry.id} />)}</div></article>; })}</div> : <div className="health-empty"><span>♥</span><strong>Choose one useful signal.</strong><p>Sleep, energy, symptoms, or a short recovery note can be enough.</p><button type="button" onClick={() => onAdd("metric")}>Create a signal</button></div>}</section>
    <aside className="movement-panel" aria-labelledby="movement-heading"><div className="health-section-head"><div><p className="section-kicker">MOVEMENT</p><h3 id="movement-heading">Recent activity</h3></div><button type="button" onClick={() => onAdd("activity")}>＋ Add</button></div>{health.workouts.length ? <div className="movement-list">{health.workouts.map((workout) => <article key={workout.id}><span>↗</span><div><strong>{workout.activity}</strong><small>{formatHealthDate(workout.performedAt)}{workout.durationMinutes ? ` · ${workout.durationMinutes} min` : ""}</small></div>{workout.effort && <b>{workout.effort}/10<small>effort</small></b>}</article>)}</div> : <p className="health-empty-copy">Movement can be anything that supports your body today.</p>}</aside></div>
    <aside className="health-principle"><span aria-hidden="true">＋</span><div><strong>Personal observations, not medical conclusions.</strong><p>Use these signals to prepare questions and notice patterns. Seek qualified care for diagnosis, treatment, or urgent concerns.</p></div></aside>
  </section>;
}

function MoneyView({ money, onAdd }: { money: MoneySnapshot; onAdd: (kind: "transaction" | "budget" | "subscription") => void }) {
  return <section className="money-view" aria-labelledby="money-view-heading">
    <div className="money-hero"><div><p className="section-kicker">MONEY · {money.monthLabel.toUpperCase()}</p><h2 id="money-view-heading">See what is safe before you decide.</h2><p>Bring income, spending guardrails, and recurring commitments into one calm monthly picture.</p></div><button className="primary-button" type="button" onClick={() => onAdd("transaction")}>＋ Add transaction</button></div>
    <div className="money-summary" aria-label="Monthly money summary"><article className="money-safe"><span>AVAILABLE AFTER COMMITMENTS</span><strong>{formatMoney(money.safeToSpend, money.currency)}</strong><small>A planning estimate—not an account balance.</small></article><article><span>↑ Income</span><strong>{formatMoney(money.income, money.currency)}</strong><small>recorded this month</small></article><article><span>↓ Spent</span><strong>{formatMoney(money.spent, money.currency)}</strong><small>recorded this month</small></article><article><span>↻ Upcoming</span><strong>{formatMoney(money.upcomingCommitments, money.currency)}</strong><small>next 30 days</small></article></div>
    <div className="money-layout">
      <section className="budget-panel" aria-labelledby="budget-panel-heading"><div className="money-section-head"><div><p className="section-kicker">CATEGORY GUARDRAILS</p><h3 id="budget-panel-heading">Give important spending a visible edge.</h3></div><button type="button" onClick={() => onAdd("budget")}>＋ Add guardrail</button></div>{money.budgets.length ? <div className="budget-list">{money.budgets.map((budget) => { const percent = budget.amount ? Math.round((budget.spent / budget.amount) * 100) : 0; const remaining = budget.amount - budget.spent; return <article className={percent >= 90 ? "close" : ""} key={budget.id}><header><div><strong>{budget.name}</strong><small>{budget.category}</small></div><span>{percent}%</span></header><div className="budget-progress"><i style={{ width: `${Math.min(100, percent)}%` }} /></div><footer><span>{formatMoney(budget.spent, budget.currency)} used</span><b className={remaining < 0 ? "over" : ""}>{remaining >= 0 ? `${formatMoney(remaining, budget.currency)} left` : `${formatMoney(Math.abs(remaining), budget.currency)} over`}</b></footer></article>; })}</div> : <div className="money-empty"><span>◎</span><strong>No category guardrails yet.</strong><p>Add one for a category that usually requires extra mental math.</p></div>}</section>
      <aside className="commitments-panel" aria-labelledby="commitments-heading"><div className="money-section-head"><div><p className="section-kicker">RECURRING</p><h3 id="commitments-heading">Commitments ahead</h3></div><button type="button" onClick={() => onAdd("subscription")}>＋ Add</button></div>{money.subscriptions.length ? <div className="commitment-list">{money.subscriptions.map((subscription) => <article key={subscription.id}><div><strong>{subscription.name}</strong><small>{subscription.nextRenewalOn ? formatShortDate(subscription.nextRenewalOn) : "Date not set"} · {subscription.cadence}</small></div><b>{formatMoney(subscription.amount, subscription.currency)}</b></article>)}</div> : <p className="money-empty-copy">No recurring commitments recorded.</p>}<div className="commitment-total"><span>Visible commitments</span><strong>{formatMoney(money.upcomingCommitments, money.currency)}</strong></div></aside>
    </div>
    <section className="transactions-panel" aria-labelledby="transactions-heading"><div className="money-section-head"><div><p className="section-kicker">RECENT ACTIVITY</p><h3 id="transactions-heading">What changed this month</h3></div><button type="button" onClick={() => onAdd("transaction")}>＋ Record another</button></div>{money.transactions.length ? <div className="transaction-list">{money.transactions.map((transaction) => <article key={transaction.id}><span className={transaction.direction}>{transaction.direction === "income" ? "↑" : "↓"}</span><div><strong>{transaction.merchant || transaction.category}</strong><small>{formatShortDate(transaction.date)} · {transaction.category}</small></div><b className={transaction.direction}>{transaction.direction === "income" ? "+" : "−"}{formatMoney(transaction.amount, transaction.currency)}</b></article>)}</div> : <div className="money-empty"><span>↕</span><strong>No transactions recorded this month.</strong><p>Start with the next expense or income you notice.</p></div>}</section>
    <aside className="money-principle"><span aria-hidden="true">◎</span><div><strong>Clarity before optimization.</strong><p>The first goal is to reduce surprise and mental load. Perfect categorization can wait.</p></div></aside>
  </section>;
}

function OutcomesView({ outcomes, milestoneOverrides, saving, onCreate, onToggleMilestone, onNextAction }: {
  outcomes: OutcomesSnapshot;
  milestoneOverrides: Record<string, boolean>;
  saving: boolean;
  onCreate: () => void;
  onToggleMilestone: (id: string, completed: boolean) => void;
  onNextAction: (project: OutcomeProject, goalId: string) => void;
}) {
  return <section className="outcomes-view" aria-labelledby="outcomes-view-heading">
    <div className="outcomes-hero">
      <div><p className="section-kicker">OUTCOMES</p><h2 id="outcomes-view-heading">Turn intentions into visible progress.</h2><p>Connect each meaningful goal to a project, a milestone, and one doable next action.</p></div>
      <button className="primary-button" type="button" onClick={onCreate}>＋ Create outcome</button>
    </div>
    <div className="outcome-summary" aria-label="Outcomes summary">
      <article><span>◎</span><div><strong>{outcomes.goals.length}</strong><small>active goals</small></div></article>
      <article><span>▰</span><div><strong>{outcomes.activeProjectCount}</strong><small>supporting projects</small></div></article>
      <article><span>→</span><div><strong>{outcomes.openTaskCount}</strong><small>linked next actions</small></div></article>
      <article><span>◇</span><div><strong>{outcomes.nextMilestoneCount}</strong><small>milestones ahead</small></div></article>
    </div>
    {outcomes.goals.length ? <div className="goal-list">{outcomes.goals.map((goal) => {
      const measurable = goal.targetValue !== null;
      return <article className="goal-card" key={goal.id}>
        <header><div><p>{goal.targetDate ? `TARGET · ${formatShortDate(goal.targetDate)}` : "ACTIVE GOAL"}</p><h3>{goal.title}</h3></div><span>{measurable ? `${goal.progressPercent}%` : `${goal.projects.length} project${goal.projects.length === 1 ? "" : "s"}`}</span></header>
        <div className="goal-progress" aria-label={measurable ? `${goal.progressPercent}% complete` : "Progress is tracked by projects and milestones"}><i style={{ width: `${measurable ? goal.progressPercent : Math.min(100, goal.projects.length * 25)}%` }} /></div>
        {measurable && <p className="goal-measure">{goal.currentValue ?? 0} of {goal.targetValue} {goal.unit}</p>}
        {goal.projects.length ? <div className="project-list">{goal.projects.map((project) => {
          const completedMilestones = project.milestones.filter((milestone) => milestoneOverrides[milestone.id] ?? milestone.completed).length;
          return <section className="project-card" key={project.id} aria-labelledby={`project-${project.id}`}>
            <div className="project-head"><div><p>{project.targetDate ? `BY ${formatShortDate(project.targetDate)}` : "SUPPORTING PROJECT"}</p><h4 id={`project-${project.id}`}>{project.title}</h4><span>{project.desiredOutcome}</span></div><button className="secondary-button" type="button" onClick={() => onNextAction(project, goal.id)}>＋ Next action</button></div>
            <div className="project-stats"><span><strong>{project.openTaskCount}</strong> open actions</span><span><strong>{project.completedTaskCount}</strong> completed</span><span><strong>{completedMilestones}/{project.milestones.length}</strong> milestones</span></div>
            {project.milestones.length ? <div className="milestone-list"><p>MILESTONES</p>{project.milestones.map((milestone) => {
              const completed = milestoneOverrides[milestone.id] ?? milestone.completed;
              return <label className={completed ? "completed" : ""} key={milestone.id}><input type="checkbox" checked={completed} disabled={saving} onChange={() => onToggleMilestone(milestone.id, completed)} /><span aria-hidden="true">{completed ? "✓" : ""}</span><strong>{milestone.title}</strong><small>{milestone.targetDate ? formatShortDate(milestone.targetDate) : "No date"}</small></label>;
            })}</div> : <button className="milestone-empty" type="button" onClick={onCreate}>Add the first milestone when the path becomes clearer.</button>}
          </section>;
        })}</div> : <div className="project-empty"><p>This goal has no supporting project yet.</p><button className="secondary-button" type="button" onClick={onCreate}>Add a project</button></div>}
      </article>;
    })}</div> : <div className="outcomes-empty"><span aria-hidden="true">◎</span><p className="section-kicker">A CALM START</p><h3>Choose one result worth moving toward.</h3><p>You do not need a complete life plan. Start with one outcome, one supporting project, and the smallest visible next step.</p><button className="primary-button" type="button" onClick={onCreate}>Create your first outcome</button></div>}
  </section>;
}

function RoutinesView({ routines, overrides, saving, onCreate, onLog }: {
  routines: RoutinesSnapshot;
  overrides: Record<string, RoutineOutcome>;
  saving: boolean;
  onCreate: () => void;
  onLog: (id: string, outcome: RoutineOutcome) => void;
}) {
  const todayRecorded = routines.completedToday + routines.minimumToday + routines.intentionalSkipToday;
  return <section className="routines-view" aria-labelledby="routines-view-heading">
    <div className="routines-hero">
      <div><p className="section-kicker">ROUTINES</p><h2 id="routines-view-heading">Build rhythms that bend, not break.</h2><p>Full effort, the minimum version, and intentional rest are all valid information—not grades.</p></div>
      <button className="primary-button" type="button" onClick={onCreate}>＋ Add routine</button>
    </div>
    <div className="routine-summary" aria-label="Today’s routine summary">
      <article><span>✓</span><div><strong>{routines.completedToday}</strong><small>full versions</small></div></article>
      <article><span>·</span><div><strong>{routines.minimumToday}</strong><small>minimum versions</small></div></article>
      <article><span>○</span><div><strong>{routines.intentionalSkipToday}</strong><small>intentional rests</small></div></article>
      <article><span>↻</span><div><strong>{Math.max(0, routines.routines.length - todayRecorded)}</strong><small>open today</small></div></article>
    </div>
    {routines.routines.length ? <div className="routine-list">{routines.routines.map((routine) => {
      const todayKey = `${routine.id}:${routines.today}`;
      const todayOutcome = overrides[todayKey] ?? routine.logs.find((log) => log.date === routines.today)?.outcome;
      const evidenceCount = routine.logs.filter((log) => log.outcome === "complete" || log.outcome === "minimum").length + (overrides[todayKey] && !routine.logs.some((log) => log.date === routines.today) && overrides[todayKey] !== "intentional_skip" ? 1 : 0);
      const progress = Math.min(100, Math.round((evidenceCount / routine.targetPerWeek) * 100));
      return <article className="routine-card" key={routine.id}>
        <header><div><p>{routine.cadenceLabel.toUpperCase()}</p><h3>{routine.title}</h3><span>Minimum: {routine.minimumVersion}</span></div><div className="routine-target"><strong>{evidenceCount}/{routine.targetPerWeek}</strong><small>this week</small></div></header>
        <div className="routine-progress" aria-label={`${Math.min(evidenceCount, routine.targetPerWeek)} of ${routine.targetPerWeek} weekly check-ins`}><i style={{ width: `${progress}%` }} /></div>
        <div className="routine-week" aria-label={`This week for ${routine.title}`}>{routines.days.map((day) => {
          const key = `${routine.id}:${day.date}`;
          const outcome = overrides[key] ?? routine.logs.find((log) => log.date === day.date)?.outcome;
          return <div className={`${day.isToday ? "today" : ""} ${outcome ?? "open"}`} key={day.date}><span>{day.label}</span><strong aria-label={`${day.label} ${day.dayNumber}: ${outcome ? routineOutcomeLabel(outcome) : "not recorded"}`}>{outcome === "complete" ? "✓" : outcome === "minimum" ? "·" : outcome === "intentional_skip" ? "○" : day.dayNumber}</strong></div>;
        })}</div>
        <div className="routine-checkin"><div><p>TODAY’S VERSION</p><span>{todayOutcome ? routineOutcomeLabel(todayOutcome) : "Choose what fits your actual capacity."}</span></div><div role="group" aria-label={`Record ${routine.title} for today`}><button className={todayOutcome === "complete" ? "selected complete" : ""} type="button" disabled={saving} onClick={() => onLog(routine.id, "complete")}>✓ Full</button><button className={todayOutcome === "minimum" ? "selected minimum" : ""} type="button" disabled={saving} onClick={() => onLog(routine.id, "minimum")}>· Minimum</button><button className={todayOutcome === "intentional_skip" ? "selected rest" : ""} type="button" disabled={saving} onClick={() => onLog(routine.id, "intentional_skip")}>○ Rest</button></div></div>
      </article>;
    })}</div> : <div className="routines-empty"><span aria-hidden="true">↻</span><p className="section-kicker">START SMALLER</p><h3>Choose one rhythm that supports your day.</h3><p>A useful routine has a version you can do on a difficult day. Two minutes can keep the doorway open.</p><button className="primary-button" type="button" onClick={onCreate}>Create your first routine</button></div>}
    <aside className="routine-principle"><span aria-hidden="true">↻</span><div><strong>No broken streaks here.</strong><p>A missed day is data. Restarting is the skill the planner helps you practice.</p></div></aside>
  </section>;
}

function LearningView({ learning, overrides, saving, onCreate, onProgress, onNote }: {
  learning: LearningSnapshot;
  overrides: Record<string, { progressValue: number; status: LearningStatus }>;
  saving: boolean;
  onCreate: () => void;
  onProgress: (item: LearningItem, progressValue: number, status: LearningStatus) => void;
  onNote: (item: LearningItem) => void;
}) {
  const items = learning.items.map((item) => ({ ...item, ...(overrides[item.id] ?? {}) }));
  const active = items.filter((item) => item.status === "active");
  const saved = items.filter((item) => item.status === "saved" || item.status === "paused");
  const completed = items.filter((item) => item.status === "completed");
  return <section className="learning-view" aria-labelledby="learning-view-heading">
    <div className="learning-hero"><div><p className="section-kicker">LEARNING</p><h2 id="learning-view-heading">Learn less at once. Keep more of what matters.</h2><p>Choose a small active shelf, make the next stopping point visible, and capture one useful idea.</p></div><button className="primary-button" type="button" onClick={onCreate}>＋ Save resource</button></div>
    <div className="learning-summary" aria-label="Learning summary"><article><span>▶</span><div><strong>{active.length}</strong><small>active now</small></div></article><article><span>◇</span><div><strong>{saved.length}</strong><small>saved for later</small></div></article><article><span>✓</span><div><strong>{completed.length}</strong><small>completed</small></div></article><article><span>✦</span><div><strong>{learning.noteCount}</strong><small>takeaways kept</small></div></article></div>
    <div className="learning-layout">
      <section className="learning-shelf" aria-labelledby="active-learning-heading"><div className="learning-section-head"><div><p className="section-kicker">CONTINUE</p><h3 id="active-learning-heading">Your active shelf</h3></div><span>{active.length > 3 ? "Consider pausing one" : "Keep the shelf light"}</span></div>{active.length ? <div className="learning-active-list">{active.map((item) => <LearningCard item={item} saving={saving} onProgress={onProgress} onNote={onNote} key={item.id} />)}</div> : <div className="learning-empty"><span>▶</span><h3>Nothing is demanding your attention.</h3><p>Start one saved resource when curiosity and capacity meet.</p></div>}</section>
      <aside className="learning-queue" aria-labelledby="learning-queue-heading"><div className="learning-section-head"><div><p className="section-kicker">LATER, NOT LOST</p><h3 id="learning-queue-heading">Saved queue</h3></div></div>{saved.length ? <div className="learning-queue-list">{saved.map((item) => <article key={item.id}><span>{learningTypeIcon(item.itemType)}</span><div><strong>{item.title}</strong><small>{item.creator || learningTypeLabel(item.itemType)}{item.status === "paused" ? " · Paused" : ""}</small></div><button type="button" disabled={saving} onClick={() => onProgress(item, item.progressValue, "active")}>Start</button></article>)}</div> : <p className="learning-queue-empty">Your saved queue is clear.</p>}<button className="learning-save-link" type="button" onClick={onCreate}>＋ Save without committing to it</button></aside>
    </div>
    {completed.length > 0 && <section className="learning-completed" aria-labelledby="learning-completed-heading"><div><p className="section-kicker">COMPLETED</p><h3 id="learning-completed-heading">Finished resources</h3></div><div>{completed.map((item) => <article key={item.id}><span>✓</span><strong>{item.title}</strong><small>{item.noteCount} takeaway{item.noteCount === 1 ? "" : "s"}</small><button type="button" onClick={() => onNote(item)}>Add takeaway</button></article>)}</div></section>}
    <aside className="learning-principle"><span aria-hidden="true">✦</span><div><strong>Completion is optional. Extraction is valuable.</strong><p>You may pause or release a resource once you have what you needed from it.</p></div></aside>
  </section>;
}

function LearningCard({ item, saving, onProgress, onNote }: { item: LearningItem; saving: boolean; onProgress: (item: LearningItem, progressValue: number, status: LearningStatus) => void; onNote: (item: LearningItem) => void }) {
  const percent = item.progressTotal ? Math.min(100, Math.round((item.progressValue / item.progressTotal) * 100)) : 0;
  return <article className="learning-card"><header><span>{learningTypeIcon(item.itemType)}</span><div><p>{learningTypeLabel(item.itemType).toUpperCase()}</p><h4>{item.title}</h4><small>{item.creator || "Source not added"}</small></div>{item.url && <a href={item.url} target="_blank" rel="noreferrer" aria-label={`Open ${item.title}`}>↗</a>}</header><div className="learning-progress"><div><span><i style={{ width: `${percent}%` }} /></span><p>{item.progressTotal ? `${item.progressValue} of ${item.progressTotal} · ${percent}%` : item.progressValue ? `${item.progressValue} units logged` : "Ready to begin"}</p></div><button type="button" disabled={saving} onClick={() => onProgress(item, item.progressValue + 1, "active")}>＋ Log one unit</button></div><footer><button type="button" disabled={saving} onClick={() => onNote(item)}>✦ Takeaway <span>{item.noteCount}</span></button><button type="button" disabled={saving} onClick={() => onProgress(item, item.progressValue, "paused")}>Pause</button><button className="complete-learning" type="button" disabled={saving} onClick={() => onProgress(item, item.progressTotal ?? item.progressValue, "completed")}>✓ Complete</button></footer></article>;
}

function learningTypeIcon(type: LearningItemType) {
  return { book: "▤", course: "▦", podcast: "◉", article: "≡", video: "▷", other: "◇" }[type];
}

function learningTypeLabel(type: LearningItemType) {
  return { book: "Book", course: "Course", podcast: "Podcast", article: "Article", video: "Video", other: "Resource" }[type];
}

function InboxView({ items, count, timezone, currency, saving, onCreateTask, onDismiss }: { items: InboxItem[]; count: number; timezone: string; currency: string; saving: boolean; onCreateTask: (item: InboxItem) => void; onDismiss: (id: string) => void }) {
  return (
    <section className="inbox-view" aria-labelledby="inbox-heading">
      <div className="inbox-hero">
        <div><p className="section-kicker">INBOX</p><h2 id="inbox-heading">Decide, don&apos;t reorganize.</h2><p>Turn one thought into a next action, or let it go.</p></div>
        <span>{count} waiting</span>
      </div>
      {items.length ? (
        <div className="inbox-list">
          {items.map((item) => {
            const suggestion = suggestInboxRouting(item.body, item.createdAtIso ?? new Date().toISOString(), timezone, currency);
            const showSuggestion = suggestion.kind !== "inbox" || suggestion.chips.length > 1;
            return (
              <article className="inbox-card" key={item.id}>
                <div>
                  <div className="inbox-card-meta">
                    <span>{item.kind}</span>
                    {item.source === "api" && <span className="inbox-source-chip">{item.sourceLabel || "API"}</span>}
                  </div>
                  <h3>{item.body}</h3>
                  <p>{item.createdAt}</p>
                  {showSuggestion && (
                    <div className="inbox-suggestion-row" aria-label="Suggested routing">
                      {suggestion.chips.map((chip) => (
                        <span key={chip.id} className={`capture-chip ${chip.tone}`}>{chip.label}</span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="inbox-actions">
                  <button className="primary-button compact" type="button" disabled={saving} onClick={() => onCreateTask(item)}>Make today&apos;s task</button>
                  <button className="text-button" type="button" disabled={saving} onClick={() => onDismiss(item.id)}>Let it go</button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="inbox-empty"><span>✓</span><h3>Your mind has room again.</h3><p>Capture anything that pulls at your attention. You can decide what it means later.</p></div>
      )}
    </section>
  );
}

function WeekView({ week, saving, onMove }: { week: WeekSnapshot; saving: boolean; onMove: (task: WeekTask, date: string | null) => void }) {
  const planned = week.days.reduce((sum, day) => sum + day.plannedMinutes, 0);
  const capacity = week.days.reduce((sum, day) => sum + day.capacityMinutes, 0);
  const overloaded = week.days.filter((day) => day.plannedMinutes > day.capacityMinutes).length;
  return <section className="week-view" aria-labelledby="week-heading">
    <div className="week-hero">
      <div><p className="section-kicker">WEEK</p><h2 id="week-heading">Shape the week before it shapes you.</h2><p>Move work into realistic days. Empty space is part of the plan.</p></div>
      <div className="week-summary" aria-label="Weekly capacity summary"><span><strong>{planned}</strong> min planned</span><span><strong>{capacity - planned > 0 ? capacity - planned : 0}</strong> min open</span><span className={overloaded ? "warning" : "calm"}><strong>{overloaded}</strong> overloaded days</span></div>
    </div>
    <div className="week-grid">
      {week.days.map((day) => {
        const percent = Math.round((day.plannedMinutes / day.capacityMinutes) * 100);
        const isOverloaded = day.plannedMinutes > day.capacityMinutes;
        return <article className={`week-day ${day.isToday ? "today" : ""} ${isOverloaded ? "overloaded" : ""}`} key={day.date}>
          <header><div><span>{day.weekday}</span><strong>{day.dayNumber}</strong><small>{day.month}</small></div>{day.isToday && <b>Today</b>}</header>
          <div className="day-capacity"><span><i style={{ width: `${Math.min(100, percent)}%` }} /></span><small>{day.plannedMinutes} / {day.capacityMinutes} min</small></div>
          <div className="week-task-list">
            {day.tasks.length ? day.tasks.map((task) => <WeekTaskCard key={task.id} task={task} week={week} saving={saving} onMove={onMove} />) : <p className="week-empty">Open space</p>}
          </div>
          {isOverloaded && <p className="overload-note">This day is carrying too much. Move one item, not the whole plan.</p>}
        </article>;
      })}
    </div>
    <section className="backlog-panel" aria-labelledby="backlog-heading">
      <div><p className="section-kicker">NOT SCHEDULED</p><h3 id="backlog-heading">Backlog without pressure</h3><p>Keep future work visible without forcing it into this week.</p></div>
      {week.backlog.length ? <div className="backlog-list">{week.backlog.map((task) => <WeekTaskCard key={task.id} task={task} week={week} saving={saving} onMove={onMove} />)}</div> : <div className="backlog-empty"><span>✓</span><p>Nothing is waiting outside the week.</p></div>}
    </section>
  </section>;
}

function WeekTaskCard({ task, week, saving, onMove }: { task: WeekTask; week: WeekSnapshot; saving: boolean; onMove: (task: WeekTask, date: string | null) => void }) {
  return <div className={`week-task ${task.completed ? "completed" : ""}`}>
    <div><strong>{task.title}</strong><span>{task.estimateMinutes} min · {task.energy} energy</span></div>
    <label><span className="sr-only">Move {task.title}</span><select aria-label={`Move ${task.title}`} value={task.scheduledFor ?? ""} disabled={saving} onChange={(event) => onMove(task, event.target.value || null)}><option value="">Backlog</option>{week.days.map((day) => <option value={day.date} key={day.date}>{day.weekday} {day.dayNumber}{day.isToday ? " · Today" : ""}</option>)}</select></label>
  </div>;
}

function ReviewView({ review, step, setStep, win, setWin, reflection, setReflection, outcomes, setOutcomes, intention, setIntention, decisions, setDecisions, checklist,setChecklist,completed, saving, onFinish }: {
  review: ReviewSnapshot;
  step: number;
  setStep: (step: number) => void;
  win: string;
  setWin: (value: string) => void;
  reflection: string;
  setReflection: (value: string) => void;
  outcomes: string[];
  setOutcomes: (values: string[]) => void;
  intention: string;
  setIntention: (value: string) => void;
  decisions: Record<string, ReviewDecision>;
  setDecisions: (values: Record<string, ReviewDecision>) => void;
  checklist:Record<string,boolean>;
  setChecklist:(values:Record<string,boolean>)=>void;
  completed: boolean;
  saving: boolean;
  onFinish: () => void;
}) {
  if (completed) return <section className="review-complete" aria-labelledby="review-complete-heading"><span aria-hidden="true">✓</span><p className="section-kicker">REVIEW COMPLETE</p><h2 id="review-complete-heading">The week is closed. You can let it go.</h2><p>{intention ? `Next week's intention: ${intention}` : "Your next week has a clear starting point."}</p><div><strong>{review.completedTasks.length}</strong><small>tasks completed</small><strong>{review.inboxCount}</strong><small>Inbox items remaining</small></div></section>;

  const steps = ["Celebrate", "Loose ends", "Outcomes", "Intention"];
  const canContinue = step !== 3 || outcomes.some((value) => value.trim());
  return <section className="review-view" aria-labelledby="review-heading">
    <div className="review-hero"><div><p className="section-kicker">WEEKLY REVIEW</p><h2 id="review-heading">Notice what happened. Decide what matters next.</h2><p>No grades, streaks, or guilt. This is a reset—not an evaluation.</p></div><span>{review.label}</span></div>
    <ol className="review-progress" aria-label="Review progress">{steps.map((label, index) => <li className={step === index + 1 ? "active" : step > index + 1 ? "done" : ""} key={label}><button type="button" onClick={() => setStep(index + 1)} aria-current={step === index + 1 ? "step" : undefined}><span>{step > index + 1 ? "✓" : index + 1}</span>{label}</button></li>)}</ol>
    <div className="review-card">
      {step === 1 && <section aria-labelledby="celebrate-heading"><p className="section-kicker">01 · CELEBRATE</p><h3 id="celebrate-heading">Start with evidence that you moved.</h3><p className="review-copy">Small completions count. So do the things that were harder than they looked.</p><div className="review-stat"><strong>{review.completedTasks.length}</strong><span>tasks completed this week</span></div>{review.completedTasks.length ? <ul className="completed-list">{review.completedTasks.map((task) => <li key={task.id}>✓ {task.title}</li>)}</ul> : <p className="review-empty">No completed tasks were recorded—and you are still allowed to begin again.</p>}<label className="review-field" htmlFor="review-win">What felt like a win? <span>optional</span><textarea id="review-win" rows={3} maxLength={1000} value={win} onChange={(event) => setWin(event.target.value)} placeholder="A conversation, a boundary, a task, or simply returning…" /></label></section>}
      {step === 2 && <section aria-labelledby="loose-ends-heading"><p className="section-kicker">02 · LOOSE ENDS</p><h3 id="loose-ends-heading">Decide once, then stop carrying it.</h3><p className="review-copy">Keep an item where it is, move it to next Monday, or release it into the backlog.</p><div className="loose-summary"><span><strong>{review.openTasks.length}</strong> open tasks</span><span><strong>{review.inboxCount}</strong> Inbox items</span></div>{review.openTasks.length ? <div className="review-task-list">{review.openTasks.map((task) => <article key={task.id}><div><strong>{task.title}</strong><small>{task.estimateMinutes} min · {task.energy} energy</small></div><label><span className="sr-only">Decision for {task.title}</span><select aria-label={`Decision for ${task.title}`} value={decisions[task.id] ?? "keep"} onChange={(event) => setDecisions({ ...decisions, [task.id]: event.target.value as ReviewDecision })}><option value="keep">Keep as planned</option><option value="next_week">Move to next Monday</option><option value="backlog">Return to backlog</option></select></label></article>)}</div> : <p className="review-empty">No open tasks need a decision.</p>}<fieldset className="review-gtd-checklist"><legend>GTD trust check <span>optional</span></legend>{[["inbox_clarified","Inbox clarified"],["waiting_followed_up","Waiting For reviewed"],["someday_reviewed","Someday/Maybe reviewed"],["projects_have_actions","Active projects have a next action"],["calendar_reviewed","Calendar reviewed"]].map(([key,label])=><label key={key}><input type="checkbox" checked={checklist[key]??false} onChange={(event)=>setChecklist({...checklist,[key]:event.target.checked})}/><span>{label}</span></label>)}</fieldset><label className="review-field" htmlFor="review-reflection">What made the week easier or harder? <span>optional</span><textarea id="review-reflection" rows={3} maxLength={2000} value={reflection} onChange={(event) => setReflection(event.target.value)} placeholder="Name the pattern without judging yourself." /></label></section>}
      {step === 3 && <section aria-labelledby="outcomes-heading"><p className="section-kicker">03 · OUTCOMES</p><h3 id="outcomes-heading">Choose what would make next week meaningful.</h3><p className="review-copy">One is enough. Three is the maximum—not the minimum.</p><div className="outcome-fields">{outcomes.map((outcome, index) => <label key={index} htmlFor={`outcome-${index}`}><span>{String(index + 1).padStart(2, "0")}</span><input id={`outcome-${index}`} maxLength={180} value={outcome} onChange={(event) => setOutcomes(outcomes.map((value, itemIndex) => itemIndex === index ? event.target.value : value))} placeholder={index === 0 ? "The one outcome that matters most" : "Optional outcome"} /></label>)}</div></section>}
      {step === 4 && <section aria-labelledby="intention-heading"><p className="section-kicker">04 · INTENTION</p><h3 id="intention-heading">Choose how you want the week to feel.</h3><p className="review-copy">This is a guide for decisions, not another target to perform.</p><label className="review-field" htmlFor="review-intention">My intention for next week <span>optional</span><textarea id="review-intention" rows={4} maxLength={500} value={intention} onChange={(event) => setIntention(event.target.value)} placeholder="Move steadily, protect recovery, ask for help sooner…" /></label><div className="review-summary"><div><strong>{outcomes.filter((value) => value.trim()).length}</strong><span>outcomes chosen</span></div><div><strong>{Object.values(decisions).filter((value) => value !== "keep").length}</strong><span>tasks adjusted</span></div></div></section>}
      <div className="review-actions"><button className="text-button" type="button" disabled={step === 1 || saving} onClick={() => setStep(step - 1)}>← Back</button>{step < 4 ? <button className="primary-button compact" type="button" disabled={!canContinue} onClick={() => setStep(step + 1)}>Continue →</button> : <button className="primary-button compact" type="button" disabled={saving} onClick={onFinish}>{saving ? "Saving review…" : "Complete weekly review"}</button>}</div>
    </div>
  </section>;
}

function updateWeekTask(week: WeekSnapshot, id: string, update: (task: WeekTask) => WeekTask): WeekSnapshot {
  return recalculateWeek({ ...week, days: week.days.map((day) => ({ ...day, tasks: day.tasks.map((task) => task.id === id ? update(task) : task) })), backlog: week.backlog.map((task) => task.id === id ? update(task) : task) });
}

function moveWeekTask(week: WeekSnapshot, id: string, scheduledFor: string | null): WeekSnapshot {
  const task = [...week.backlog, ...week.days.flatMap((day) => day.tasks)].find((item) => item.id === id);
  if (!task) return week;
  const moved = { ...task, scheduledFor };
  const next: WeekSnapshot = {
    ...week,
    backlog: week.backlog.filter((item) => item.id !== id),
    days: week.days.map((day) => ({ ...day, tasks: day.tasks.filter((item) => item.id !== id) })),
  };
  if (scheduledFor) next.days = next.days.map((day) => day.date === scheduledFor ? { ...day, tasks: [...day.tasks, moved] } : day);
  else next.backlog = [moved, ...next.backlog];
  return recalculateWeek(next);
}

function addTaskToWeek(week: WeekSnapshot, task: WeekTask): WeekSnapshot {
  if (!task.scheduledFor) return recalculateWeek({ ...week, backlog: [task, ...week.backlog] });
  return recalculateWeek({ ...week, days: week.days.map((day) => day.date === task.scheduledFor ? { ...day, tasks: [...day.tasks, task] } : day) });
}

function recalculateWeek(week: WeekSnapshot): WeekSnapshot {
  return { ...week, days: week.days.map((day) => ({ ...day, plannedMinutes: day.tasks.filter((task) => !task.completed).reduce((sum, task) => sum + task.estimateMinutes, 0) })) };
}

function PanelHeading({ number, title, detail, onDetailClick }: { number: string; title: string; detail: string; onDetailClick?: () => void }) {
  return (
    <div className="panel-heading">
      <div><span className="panel-number">{number}</span><h3>{title}</h3></div>
      {onDetailClick ? (
        <button className="panel-detail text-button" type="button" onClick={onDetailClick}>{detail}</button>
      ) : (
        <span className="panel-detail">{detail}</span>
      )}
    </div>
  );
}

function EnergyTag({ level }: { level: EnergyLevel }) {
  return <span className={`energy-tag ${level.toLowerCase()}`}>{level} energy</span>;
}

function formatShortDate(date: string) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}

function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: amount % 1 ? 2 : 0 }).format(amount);
}

function monthEndFor(date: string) {
  const [year, month] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

function dateAtNoonIso(date: string) {
  return `${date}T12:00:00+00:00`;
}

function formatHealthDate(date: string) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(date));
}

function healthEntryValue(metric: HealthMetric, entry: HealthMetric["entries"][number]) {
  if (metric.valueType === "number") return `${entry.numericValue ?? "—"}${metric.unit ? ` ${metric.unit}` : ""}`;
  if (metric.valueType === "boolean") return entry.booleanValue ? "Yes" : "No";
  return entry.textValue || "—";
}

function healthSignalHeight(metric: HealthMetric, entry: HealthMetric["entries"][number]) {
  if (metric.valueType !== "number" || entry.numericValue === null) return entry.booleanValue || entry.textValue ? 60 : 20;
  const values = metric.entries.flatMap((item) => item.numericValue === null ? [] : [item.numericValue]);
  const max = Math.max(...values, 1);
  return Math.max(18, Math.round((entry.numericValue / max) * 100));
}

function routineOutcomeLabel(outcome: RoutineOutcome) {
  if (outcome === "complete") return "Full version recorded";
  if (outcome === "minimum") return "Minimum version recorded—it counts";
  return "Intentional rest recorded";
}
