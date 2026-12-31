import type { EnergyLevel } from "./planner.ts";
import type { AppView } from "./navigation.ts";

export type SmartCaptureKind = "inbox" | "task" | "shopping" | "expense" | "income" | "learning";
export type CapturePreviewChip = {
  id: string;
  label: string;
  tone: "brand" | "teal" | "amber" | "violet" | "neutral";
};
export type ParsedCapture = {
  raw: string;
  kind: SmartCaptureKind;
  cleanTitle: string;
  estimateMinutes: number;
  energy: EnergyLevel;
  targetDate: string | null;
  targetDateLabel: string | null;
  amount: number | null;
  currency: string;
  quantity: string;
  url: string;
  chips: CapturePreviewChip[];
};

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const datePattern = /\b(today|tomorrow|tmr|next week|sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)\b/i;
const durationPattern = /\b(?:(\d+(?:\.\d+)?)\s*(?:h|hrs?|hours?)|(\d+)\s*(?:m|mins?|minutes?))\b/i;
const energyPattern = /#(?:low|med(?:ium)?|high)\b|\b(?:(?:low|medium|high) energy|deep work)\b/i;
const shoppingPrefix = /^(?:buy\s+|shop\s+|groceries:\s*)/i;
const shoppingTag = /#shop(?:ping)?\b/i;
const learningTag = /#learn(?:ing)?\b/i;
const taskMarker = /#task\b|!/gi;
const quantityPattern = /^(x\d+|\d+(?:\.\d+)?(?:\s+(?:bags?|packs?|bottles?|box(?:es)?|cans?|jars?|cartons?|rolls?|bunch(?:es)?|kg|g|lb|oz|l|ml))?)\s+(?:of\s+)?/i;

function resolveDate(token: string, todayIso: string) {
  const date = new Date(`${todayIso}T12:00:00Z`);
  if (!Number.isFinite(date.getTime())) return null;
  const weekday = weekdays.findIndex((day) => day.toLowerCase().startsWith(token));
  let offset = 1;
  let label = "Tomorrow";
  if (weekday >= 0) {
    offset = (weekday - date.getUTCDay() + 7) % 7 || 7;
    label = weekdays[weekday];
  } else if (token === "today") {
    offset = 0;
    label = "Today";
  } else if (token === "next week") {
    offset = 7;
    label = "Next week";
  }
  date.setUTCDate(date.getUTCDate() + offset);
  return { date: date.toISOString().slice(0, 10), label };
}

const currencySymbols: Record<string, string> = { "$": "USD", "€": "EUR", "£": "GBP" };
const currencies = new Set(Intl.supportedValuesOf("currency"));

function parseMoney(text: string, defaultCurrency: string) {
  const prefix = text.match(/^(?:(spent|paid|expense|earned|income|received)\s+|\+\s*)/i);
  if (!prefix) return null;
  const rest = text.slice(prefix[0].length);
  if (rest.match(durationPattern)?.index === 0) return null;
  const payment = rest.match(/^(?:([$€£]|[a-z]{3})\s*)?(\d+(?:,\d{3})*(?:\.\d{1,2})?)(?=\s|$|[.,](?!\d))/i);
  if (!payment) return null;
  const amount = Number(payment[2].replaceAll(",", ""));
  if (!Number.isFinite(amount)) return null;
  let merchant = rest.slice(payment[0].length).trim();
  let currency = currencySymbols[payment[1]] ?? payment[1]?.toUpperCase();
  if (currency && !currencies.has(currency) && currency !== defaultCurrency) return null;
  if (!currency) {
    // A three-letter word like "for" may be the start of the description.
    const suffix = merchant.match(/^[a-z]{3}\b/i)?.[0].toUpperCase();
    if (suffix && (currencies.has(suffix) || suffix === defaultCurrency)) {
      currency = suffix;
      merchant = merchant.slice(3).trim();
    }
  }
  const kind = /^(spent|paid|expense)$/i.test(prefix[1]) ? "expense" : "income";
  return { kind, amount, currency: currency ?? defaultCurrency, merchant: merchant.replace(/^(?:on|for|at|from)\b\s*/i, "") } as const;
}

function cleanTitle(text: string, raw: string) {
  let stripped = text.replace(/\s+/g, " ").trim().replace(/^[,.:;–—-]+\s*|[\s,.:;!?–—-]+$/g, "");
  // Only remove a dangling preposition when a token followed it in the original.
  if (!raw.trim().replace(/[\s,.:;!?–—-]+$/, "").endsWith(stripped)) {
    stripped = stripped.replace(/(?:\s+(?:on|for|at|by|from))+$/i, "");
  }
  const title = stripped || raw.trim().replace(/\s+/g, " ");
  return title.charAt(0).toUpperCase() + title.slice(1);
}

function intentChip({ kind, targetDateLabel: date, quantity, url, amount, currency }: Omit<ParsedCapture, "chips">): CapturePreviewChip {
  const id = "intent";
  switch (kind) {
    case "inbox": return { id, label: "Inbox capture", tone: "neutral" };
    case "task": return { id, label: date ? `Task · ${date}` : "Task", tone: "brand" };
    case "shopping": return { id, label: quantity ? `Shopping · ${quantity}` : "Shopping", tone: "teal" };
    case "learning": return { id, label: url ? "Learning · Link" : "Learning", tone: "violet" };
    case "expense":
    case "income": {
      const symbol = Object.keys(currencySymbols).find((key) => currencySymbols[key] === currency);
      const value = `${symbol ?? currency + " "}${amount}`;
      return kind === "expense"
        ? { id, label: `Expense · ${value}`, tone: "amber" }
        : { id, label: `Income · ${value}`, tone: "teal" };
    }
  }
}

export function parseSmartCapture(input: string, todayIso: string, defaultCurrency = "USD"): ParsedCapture {
  // Isolate the link first so paths, fragments and query strings never become task signals.
  const url = input.match(/https?:\/\/[^\s<>]+/i)?.[0].replace(/[.,;!?]+$/, "") ?? "";
  let text = (url ? input.replace(url, " ") : input).trim().replace(/\s+/g, " ");
  const shopping = shoppingPrefix.test(text) || shoppingTag.test(text);
  const money = shopping ? null : parseMoney(text, defaultCurrency);
  const currency = money?.currency ?? defaultCurrency;
  const amount = money?.amount ?? null;
  const learning = Boolean(url) || learningTag.test(text);
  const explicitTask = text.match(taskMarker);
  text = (money?.merchant ?? text).replace(shoppingTag, " ").replace(learningTag, " ").replace(taskMarker, " ").trim();

  const duration = text.match(durationPattern);
  const energyToken = text.match(energyPattern)?.[0].toLowerCase();
  const dateToken = text.match(datePattern)?.[0].toLowerCase();
  const target = dateToken ? resolveDate(dateToken, todayIso) : null;
  const minutes = duration?.[1] ? Math.round(Number(duration[1]) * 60) : Number(duration?.[2] ?? 25);
  const estimateMinutes = Math.min(240, Math.max(5, minutes));
  const energy = energyToken?.includes("low") ? "Low"
    : energyToken?.includes("high") || energyToken === "deep work" ? "High" : "Medium";
  text = text.replace(durationPattern, " ").replace(energyPattern, " ").replace(datePattern, " ").trim();

  let kind: SmartCaptureKind;
  let quantity = "";
  if (shopping) {
    kind = "shopping";
    text = text.replace(shoppingPrefix, "");
    const match = text.match(quantityPattern);
    if (match) {
      quantity = match[1];
      text = text.slice(match[0].length);
    }
  } else if (money) {
    kind = money.kind;
  } else if (learning) {
    kind = "learning";
    text = text.replace(/^(?:read|watch|study|learn)\b\s*/i, "");
  } else {
    kind = explicitTask || duration || energyToken || dateToken ? "task" : "inbox";
  }

  const targetDateLabel = target?.label ?? null;
  const capture = {
    raw: input, kind, cleanTitle: cleanTitle(text, input), estimateMinutes, energy,
    targetDate: target?.date ?? null, targetDateLabel, amount, currency, quantity, url,
  } satisfies Omit<ParsedCapture, "chips">;
  const chips = [intentChip(capture)];
  if (targetDateLabel && kind !== "task") chips.push({ id: "date", label: targetDateLabel, tone: "brand" });
  if (duration) chips.push({ id: "duration", label: `${estimateMinutes} min`, tone: "neutral" });
  if (energyToken) chips.push({ id: "energy", label: `${energy} energy`, tone: "teal" });

  return { ...capture, chips };
}

export type CaptureSuggestion = Omit<ParsedCapture, "raw" | "cleanTitle"> & {
  view: AppView;
  title: string;
};

export function safeDateKeyInZone(input: string | Date, timeZone: string): string {
  const date = new Date(input);
  if (!Number.isFinite(date.getTime())) return new Date().toISOString().slice(0, 10);
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      year: "numeric", month: "2-digit", day: "2-digit", timeZone,
    }).formatToParts(date);
    const part = (type: string) => parts.find((entry) => entry.type === type)!.value;
    return `${part("year")}-${part("month")}-${part("day")}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function inboxFallback(input: string, currency: string): CaptureSuggestion {
  const firstLine = input.trim().split(/[\r\n]/, 1)[0];
  return {
    kind: "inbox", view: "inbox", title: (firstLine.trim() || input.trim()).slice(0, 180),
    estimateMinutes: 25, energy: "Medium", targetDate: null, targetDateLabel: null,
    amount: null, currency, quantity: "", url: "",
    chips: [{ id: "intent", label: "Inbox capture", tone: "neutral" }],
  };
}

export function suggestInboxRouting(
  input: string, capturedAtIso: string, timeZone: string, defaultCurrency = "USD",
): CaptureSuggestion {
  if (/[\r\n]/.test(input) || input.trim().length > 240) return inboxFallback(input, defaultCurrency);

  const capturedOn = safeDateKeyInZone(capturedAtIso, timeZone);
  const parsed = parseSmartCapture(input, capturedOn, defaultCurrency);
  const views: Record<SmartCaptureKind, AppView> = {
    inbox: "inbox",
    task: parsed.targetDate && parsed.targetDate !== capturedOn ? "week" : "today",
    shopping: "lifestyle",
    learning: "learning",
    expense: "money",
    income: "money",
  };
  const { kind, cleanTitle, estimateMinutes, energy, targetDate, targetDateLabel, amount, currency, quantity, url, chips } = parsed;
  return {
    kind, view: views[kind], title: cleanTitle.slice(0, 180), estimateMinutes, energy,
    targetDate, targetDateLabel, amount, currency, quantity, url, chips,
  };
}
