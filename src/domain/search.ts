export type SearchDestination =
  | "today"
  | "inbox"
  | "gtd"
  | "prioritize"
  | "focus"
  | "time-blocks"
  | "week"
  | "outcomes"
  | "routines"
  | "learning"
  | "reflection"
  | "money"
  | "health"
  | "lifestyle";

export type PlannerSearchResult = {
  id: string;
  title: string;
  detail: string;
  section: string;
  view: SearchDestination;
};
