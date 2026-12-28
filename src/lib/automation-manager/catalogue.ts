// Phase 513: the Automation manager. The ready-made automations and what each lets you choose, in the
// words the page uses. Pure: the page, its form in the browser and the worker read this file. What an
// automation finds is in ./collect, and how it is sent in ./engine.
import { KIND_SHORT } from "@/lib/service-contracts/terms";

export type Params = Record<string, string | string[]>;
export type FieldDef = {
  name: string;
  label: string;
  /** "multi": any of the options, at least one. "one": one of them. "time": HH:MM. */
  type: "multi" | "one" | "time";
  options?: { value: string; label: string }[];
  hint?: string;
};

/** Who can be told. "management" is the list at the top of the page; a person is "user:<id>". */
export const RECIPIENTS = {
  owner: "Contract owner",
  renewalOwner: "Renewal owner",
  accountManager: "Account manager",
  technician: "Technician",
  manager: "Technician's manager",
  group: "Group",
  management: "Management",
} as const;
export type RecipientKey = keyof typeof RECIPIENTS;

/** "now": within five minutes of it happening. "list": one list at a set time. */
export type Timing = "now" | "list";

export type AutomationKind = {
  key: string;
  group: string;
  title: string;
  /** What it is for, in one line. */
  why: string;
  timing: Timing;
  fields: FieldDef[];
  defaults: Params;
  recipients: RecipientKey[];
  defaultRecipients: RecipientKey[];
  /** The settings in words, as the list shows them. */
  says: (p: Params) => string;
};

const opts = (o: Record<string, string>) => Object.entries(o).map(([value, label]) => ({ value, label }));
const WEEKDAYS: Record<string, string> = { "1": "Monday", "2": "Tuesday", "3": "Wednesday", "4": "Thursday", "5": "Friday", "6": "Saturday", "0": "Sunday" };
const contractKinds: FieldDef = { name: "kinds", label: "Which contracts", type: "multi", options: opts(KIND_SHORT) };
const time: FieldDef = { name: "time", label: "At", type: "time" };
const weekday: FieldDef = { name: "weekday", label: "Every", type: "one", options: opts(WEEKDAYS) };
const onDays: FieldDef = { name: "on", label: "On", type: "one", options: opts({ work: "Working days", all: "Every day" }) };
const clock: FieldDef = { name: "clock", label: "Count", type: "one", options: opts({ work: "Working hours only", all: "Every hour" }) };

const text = (p: Params, name: string) => (typeof p[name] === "string" ? (p[name] as string) : "");
const many = (p: Params, name: string) => (Array.isArray(p[name]) ? (p[name] as string[]) : []);
export const and = (words: string[]) => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
const labels = (f: FieldDef, values: string[]) => f.options!.filter((o) => values.includes(o.value)).map((o) => o.label);
const kindsText = (p: Params) => (many(p, "kinds").length === contractKinds.options!.length ? "All contracts" : `${and(labels(contractKinds, many(p, "kinds")))} contracts`);
const daily = (p: Params) => `${text(p, "on") === "work" ? "every working day" : "every day"} at ${text(p, "time")}`;
const weekly = (p: Params) => `every ${WEEKDAYS[text(p, "weekday")] ?? "week"} at ${text(p, "time")}`;
const minutesWords: Record<string, string> = { "15": "15 minutes", "30": "30 minutes", "60": "1 hour", "120": "2 hours", "240": "4 hours", "480": "8 hours" };
const hoursWords: Record<string, string> = { "2": "2 hours", "4": "4 hours", "8": "8 hours", "24": "24 hours", "48": "48 hours" };

export const AUTOMATION_KINDS: AutomationKind[] = [
  {
    key: "contract.ending",
    group: "Contracts and visits",
    title: "Contract is about to end",
    why: "So a renewal is never forgotten.",
    timing: "list",
    fields: [{ name: "days", label: "How long before", type: "multi", options: opts({ "90": "90 days", "60": "60 days", "30": "30 days", "15": "15 days", "7": "7 days", "1": "1 day" }) }, contractKinds, time],
    defaults: { days: ["90", "60", "30", "7"], kinds: ["AMC", "CMC", "OM"], time: "09:00" },
    recipients: ["owner", "renewalOwner", "accountManager", "management"],
    defaultRecipients: ["owner", "management"],
    says: (p) => `${kindsText(p)}, ${and([...many(p, "days")].sort((a, b) => Number(b) - Number(a)))} days before, in one list at ${text(p, "time")}`,
  },
  {
    key: "contract.ended",
    group: "Contracts and visits",
    title: "Contract has ended and is not renewed",
    why: "Customers you may be serving without a contract.",
    timing: "list",
    fields: [contractKinds, { name: "within", label: "Ended in the last", type: "one", options: opts({ "30": "30 days", "90": "90 days", "365": "Year", all: "Any time" }) }, weekday, time],
    defaults: { kinds: ["AMC", "CMC", "OM"], within: "365", weekday: "1", time: "09:00" },
    recipients: ["owner", "renewalOwner", "accountManager", "management"],
    defaultRecipients: ["management"],
    says: (p) => `${kindsText(p)}, one list ${weekly(p)} until each is renewed or cancelled`,
  },
  {
    key: "visit.coming",
    group: "Contracts and visits",
    title: "Site visit is coming up",
    why: "So the engineer and the customer are ready.",
    timing: "list",
    fields: [{ name: "days", label: "How long before", type: "one", options: opts({ "1": "1 day", "3": "3 days", "7": "7 days", "14": "14 days" }) }, time],
    defaults: { days: "3", time: "09:00" },
    recipients: ["owner", "accountManager", "management"],
    defaultRecipients: ["owner"],
    says: (p) => `${text(p, "days") === "1" ? "1 day" : `${text(p, "days")} days`} before the visit, at ${text(p, "time")}`,
  },
  {
    key: "visit.late",
    group: "Contracts and visits",
    title: "Site visit was not done",
    why: "A visit you promised in the contract was missed.",
    timing: "list",
    fields: [time],
    defaults: { time: "09:00" },
    recipients: ["owner", "accountManager", "management"],
    defaultRecipients: ["owner", "management"],
    says: (p) => `The morning after its day, at ${text(p, "time")}`,
  },
  {
    key: "escalation.raised",
    group: "Escalations",
    title: "A request is escalated",
    why: "Management knows from the first escalation, with the whole conversation in the mail.",
    timing: "now",
    fields: [
      { name: "from", label: "Tell them from", type: "one", options: opts({ "1": "The first escalation", "2": "The second one only" }) },
      { name: "by", label: "Escalated by", type: "multi", options: opts({ person: "A customer or technician", clock: "The clock (request is late)" }) },
    ],
    defaults: { from: "1", by: ["person", "clock"] },
    recipients: ["manager", "group", "management"],
    defaultRecipients: ["management"],
    says: (p) => `${text(p, "from") === "2" ? "From the second escalation" : "From the first escalation"}, at once, with the whole conversation`,
  },
  {
    key: "request.unpicked",
    group: "Requests",
    title: "Nobody has taken a new request",
    why: "A customer is waiting and no technician has it yet.",
    timing: "now",
    fields: [{ name: "minutes", label: "After", type: "one", options: opts({ "15": "15 minutes", "30": "30 minutes", "60": "1 hour", "120": "2 hours", "240": "4 hours" }) }, clock],
    defaults: { minutes: "30", clock: "work" },
    recipients: ["group", "management"],
    defaultRecipients: ["group", "management"],
    says: (p) => `After ${minutesWords[text(p, "minutes")]}${text(p, "clock") === "work" ? " of working time" : ""}, at once`,
  },
  {
    key: "request.waiting",
    group: "Requests",
    title: "Customer is waiting for an answer",
    why: "They wrote again and nobody replied.",
    timing: "now",
    fields: [{ name: "hours", label: "After", type: "one", options: opts(hoursWords) }, clock],
    defaults: { hours: "4", clock: "work" },
    recipients: ["technician", "manager", "group", "management"],
    defaultRecipients: ["technician", "manager"],
    says: (p) => `After ${hoursWords[text(p, "hours")]}${text(p, "clock") === "work" ? " of working time" : ""}, at once`,
  },
  {
    key: "request.late",
    group: "Requests",
    title: "Request is past its due time",
    why: "The time you promised the customer is over.",
    timing: "now",
    fields: [{ name: "what", label: "Which time", type: "multi", options: opts({ response: "First answer", resolution: "Solution" }) }],
    defaults: { what: ["response", "resolution"] },
    recipients: ["technician", "manager", "group", "management"],
    defaultRecipients: ["technician", "manager"],
    says: (p) => `${and(many(p, "what").map((w) => (w === "response" ? "First answer" : many(p, "what").length > 1 ? "solution" : "Solution")))} late, at once`,
  },
  {
    key: "request.repeat",
    group: "Requests",
    title: "Same site keeps having trouble",
    why: "Many requests from one site often have one cause. Fix the cause.",
    timing: "list",
    fields: [{ name: "count", label: "At least", type: "one", options: opts({ "3": "3 requests", "5": "5 requests", "10": "10 requests" }) }, { name: "days", label: "In the last", type: "one", options: opts({ "7": "7 days", "30": "30 days", "90": "90 days" }) }, weekday, time],
    defaults: { count: "5", days: "30", weekday: "1", time: "09:00" },
    recipients: ["accountManager", "management"],
    defaultRecipients: ["management"],
    says: (p) => `${text(p, "count")} or more requests in ${text(p, "days")} days, ${weekly(p)}`,
  },
  {
    key: "feedback.low",
    group: "Customers and passwords",
    title: "Customer is not happy",
    why: "A low score in the feedback. Call them the same day.",
    timing: "now",
    fields: [{ name: "score", label: "Score", type: "one", options: opts({ "2": "2 or lower", "3": "3 or lower" }), hint: "From 1 (worst) to 5 (best)." }],
    defaults: { score: "2" },
    recipients: ["technician", "manager", "management"],
    defaultRecipients: ["manager", "management"],
    says: (p) => `A score of ${text(p, "score")} or lower out of 5, at once`,
  },
  {
    key: "password.due",
    group: "Customers and passwords",
    title: "Passwords that must be changed",
    why: "Past their change date, or known to someone who left.",
    timing: "list",
    fields: [weekday, time],
    defaults: { weekday: "1", time: "09:00" },
    recipients: ["management"],
    defaultRecipients: ["management"],
    says: (p) => `One list ${weekly(p)}: how many at which site, never a password`,
  },
  {
    key: "summary.daily",
    group: "Summary",
    title: "Morning summary",
    why: "The whole desk in one mail: open, late, escalated, contracts, visits.",
    timing: "list",
    fields: [onDays, time],
    defaults: { on: "work", time: "09:00" },
    recipients: ["management"],
    defaultRecipients: ["management"],
    says: (p) => `One mail ${daily(p)}`,
  },
];

export const kindOf = (key: string) => AUTOMATION_KINDS.find((k) => k.key === key) ?? null;
export const AUTOMATION_GROUPS = [...new Set(AUTOMATION_KINDS.map((k) => k.group))];

const isTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** Settings as they may be used: what is stored or posted, with the default for whatever does not fit. Never throws. */
export function cleanParams(kind: AutomationKind, raw: unknown): Params {
  const given = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out: Params = {};
  for (const f of kind.fields) {
    const v = given[f.name];
    const fits = (x: unknown): x is string => typeof x === "string" && Boolean(f.options?.some((o) => o.value === x));
    if (f.type === "multi") {
      const list = Array.isArray(v) ? f.options!.map((o) => o.value).filter((o) => v.includes(o)) : [];
      out[f.name] = list.length ? list : (kind.defaults[f.name] ?? []);
    } else if (f.type === "one") out[f.name] = fits(v) ? v : (kind.defaults[f.name] ?? f.options![0].value);
    else out[f.name] = typeof v === "string" && isTime(v) ? v : (kind.defaults[f.name] ?? "09:00");
  }
  return out;
}

/** What is wrong with posted settings, by field; empty when they can be saved. */
export function paramErrors(kind: AutomationKind, given: Params): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  for (const f of kind.fields) {
    const v = given[f.name];
    if (f.type === "multi" && !(Array.isArray(v) && v.some((x) => f.options!.some((o) => o.value === x)))) errors[f.name] = ["Choose at least one."];
    if (f.type === "time" && !(typeof v === "string" && isTime(v))) errors[f.name] = ["A time such as 09:00."];
  }
  return errors;
}

/** The recipients that fit a kind: its own words, Management, and people. */
export const cleanRecipients = (kind: AutomationKind, given: readonly string[]) => [...new Set(given.filter((r) => (kind.recipients as string[]).includes(r) || /^user:[a-z0-9]{1,40}$/.test(r)))].slice(0, 60);
