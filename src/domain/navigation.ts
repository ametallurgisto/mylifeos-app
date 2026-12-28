import type { SearchDestination } from "./search.ts";

export type AppView = SearchDestination | "review";
export type PrimaryAnchor = "today" | "plan" | "focus" | "reflect" | "life";
export type PlanSubView = "inbox" | "gtd" | "prioritize" | "time-blocks" | "week";
export type ReflectSubView = "reflection" | "review";
export type LifeHubView = "outcomes" | "routines" | "learning" | "money" | "health" | "lifestyle";

export type NavIconName =
  | "today" | "inbox" | "gtd" | "prioritize" | "focus" | "timeBlocks" | "week"
  | "review" | "outcomes" | "routines" | "learning" | "journal" | "money"
  | "health" | "lifestyle" | "hubs" | "preferences" | "attention" | "check" | "clock" | "sparkle";

export type NavTabSpec<TView extends string = AppView> = {
  id: TView;
  label: string;
  shortLabel: string;
  icon: NavIconName;
};

export const PRIMARY_ANCHORS: readonly NavTabSpec<PrimaryAnchor>[] = [
  { id: "today", label: "Today", shortLabel: "Today", icon: "today" },
  { id: "plan", label: "Plan", shortLabel: "Plan", icon: "inbox" },
  { id: "focus", label: "Focus", shortLabel: "Focus", icon: "focus" },
  { id: "reflect", label: "Reflect", shortLabel: "Reflect", icon: "journal" },
  { id: "life", label: "Life", shortLabel: "Life", icon: "hubs" },
];

export const PLAN_SUBTABS: readonly NavTabSpec<PlanSubView>[] = [
  { id: "inbox", label: "Inbox", shortLabel: "Inbox", icon: "inbox" },
  { id: "gtd", label: "GTD", shortLabel: "GTD", icon: "gtd" },
  { id: "prioritize", label: "Prioritize", shortLabel: "Prioritize", icon: "prioritize" },
  { id: "time-blocks", label: "Time blocks", shortLabel: "Time blocks", icon: "timeBlocks" },
  { id: "week", label: "Week", shortLabel: "Week", icon: "week" },
];

export const REFLECT_SUBTABS: readonly NavTabSpec<ReflectSubView>[] = [
  { id: "reflection", label: "Daily Journal", shortLabel: "Journal", icon: "journal" },
  { id: "review", label: "Weekly Review", shortLabel: "Review", icon: "review" },
];

export const LIFE_HUB_TABS: readonly NavTabSpec<LifeHubView>[] = [
  { id: "outcomes", label: "Outcomes", shortLabel: "Outcomes", icon: "outcomes" },
  { id: "routines", label: "Routines", shortLabel: "Routines", icon: "routines" },
  { id: "learning", label: "Learning", shortLabel: "Learning", icon: "learning" },
  { id: "money", label: "Money", shortLabel: "Money", icon: "money" },
  { id: "health", label: "Health", shortLabel: "Health", icon: "health" },
  { id: "lifestyle", label: "Lifestyle", shortLabel: "Lifestyle", icon: "lifestyle" },
];

export function isPlanSubView(view: AppView): view is PlanSubView {
  return PLAN_SUBTABS.some((tab) => tab.id === view);
}

export function isReflectSubView(view: AppView): view is ReflectSubView {
  return REFLECT_SUBTABS.some((tab) => tab.id === view);
}

export function isLifeHubView(view: AppView): view is LifeHubView {
  return LIFE_HUB_TABS.some((tab) => tab.id === view);
}

export function getAnchorForView(view: AppView): PrimaryAnchor {
  if (isPlanSubView(view)) return "plan";
  if (isReflectSubView(view)) return "reflect";
  if (isLifeHubView(view)) return "life";
  return view;
}

export function getSubtabsForAnchor(anchor: PrimaryAnchor): readonly NavTabSpec<AppView>[] {
  switch (anchor) {
    case "plan": return PLAN_SUBTABS;
    case "reflect": return REFLECT_SUBTABS;
    case "life": return LIFE_HUB_TABS;
    case "today":
    case "focus": return [];
  }
}

export function resolveAnchorTargetView(
  anchor: PrimaryAnchor,
  memory: { plan?: PlanSubView; reflect?: ReflectSubView; life?: LifeHubView },
): AppView {
  switch (anchor) {
    case "plan": return memory.plan ?? "inbox";
    case "reflect": return memory.reflect ?? "reflection";
    case "life": return memory.life ?? "outcomes";
    case "today":
    case "focus": return anchor;
  }
}
