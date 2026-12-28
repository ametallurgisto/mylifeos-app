export type GtdList = "next_action" | "waiting_for" | "someday";
export type GtdContext = "office" | "home" | "computer" | "phone" | "errands" | "meetings" | "anywhere";

export type GtdTask = {
  id: string;
  title: string;
  nextAction: string;
  list: GtdList;
  context: GtdContext | null;
  estimateMinutes: number | null;
  energy: "Low" | "Medium" | "High";
  projectId: string | null;
  delegatedTo: string;
  followUpOn: string | null;
  reviewOn: string | null;
  version: number;
};

export type GtdProject = { id: string; title: string; desiredOutcome: string; openNextActions: number; needsNextAction: boolean };
export type GtdReference = { id: string; title: string; body: string; updatedAt: string };
export type GtdSnapshot = {
  inbox: Array<{ id: string; body: string; kind: string; createdAt: string; version: number }>;
  nextActions: GtdTask[];
  waitingFor: GtdTask[];
  someday: GtdTask[];
  projects: GtdProject[];
  reference: GtdReference[];
  counts: { tasks:number;projects:number;reference:number };
};

export type ProcessInboxGtdInput = {
  inboxId: string;
  expectedVersion: number;
  destination: "two_minute" | "next_action" | "project" | "waiting_for" | "someday" | "reference" | "release";
  title: string;
  nextAction: string;
  context: GtdContext | null;
  estimateMinutes: number | null;
  energy: "Low" | "Medium" | "High" | null;
  projectId: string | null;
  projectTitle: string;
  desiredOutcome: string;
  delegatedTo: string;
  followUpOn: string | null;
  reviewOn: string | null;
  referenceBody: string;
};

export function isActionableGtdList(list: GtdList) { return list === "next_action"; }
export function gtdListLabel(list: GtdList) { return list === "next_action" ? "Next Actions" : list === "waiting_for" ? "Waiting For" : "Someday/Maybe"; }
export function projectNeedsNextAction(project: { status: string; openNextActions: number }) { return project.status === "active" && project.openNextActions === 0; }
