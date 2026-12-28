// Phase 513: what each automation finds, now. One function a kind; each answers with the lines of the
// mail, who a line concerns, and a key that says "told already". Read only.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { dayText } from "@/lib/history-values";
import { addBusinessMinutes, type BusinessCalendar } from "@/lib/requests/business-hours";
import { loadCalendar } from "@/lib/requests/calendar";
import { formatRef } from "@/lib/requests/ref";
import { DAY_MS, isoDay, KIND_SHORT, serviceContractRef, type ServiceContractKind } from "@/lib/service-contracts/terms";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { leavers } from "@/lib/vault/access";
import { changeDue } from "@/lib/vault/service";
import { type AutomationKind, type Params, type RecipientKey } from "./catalogue";

export type Item = {
  /** What is remembered once it is told, so it is told once. Null: listed every time. */
  key: string | null;
  /** For what is told at once: when it happened. From before the automation was switched on it is no news. */
  at?: Date;
  title: string;
  sub: string;
  /** The figure at the right: "30 days", "2 of 5". */
  tag: string;
  tone: "red" | "amber" | "green" | "plain";
  link: string;
  /** People (ids) by the word they are chosen with, and a group's own addresses. */
  who: Partial<Record<Exclude<RecipientKey, "management" | "group">, (string | null | undefined)[]>>;
  groupId?: string | null;
  /** People who have heard of it already, by the desk's own mail. */
  told?: string[];
  /** A request whose whole conversation goes into the mail. */
  requestId?: string;
  /** Said in words before the lines: why it was escalated, what the customer wrote. */
  says?: string[];
  /** Keys this line tells of as well: the first of two escalations that came together. */
  also?: string[];
  entity?: { type: string; id: string };
};

export type Found = {
  items: Item[];
  /** The subject and the first line for `n` lines. */
  headline: (n: number) => string;
  /** For a list: one line over it. */
  intro?: string;
  /** For what is told at once: which ones a look now counts, such as "in the last 7 days". */
  span?: string;
  /** The button under the list. */
  button: { label: string; path: string };
  /** A contract the automation speaks for: the desk's own reminder stays quiet about it. */
  contractIds?: string[];
};

const many = (p: Params, name: string) => (Array.isArray(p[name]) ? (p[name] as string[]) : []);
const text = (p: Params, name: string) => (typeof p[name] === "string" ? (p[name] as string) : "");
const s = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
/** Whole days from now to a day kept as UTC midnight: 0 today. */
const daysTo = (day: Date, now: Date) => Math.round((day.getTime() - Date.parse(isoDay(now))) / DAY_MS);

/** The service contracts a contract automation speaks for. */
export const contractKindsOf = (params: Params) => many(params, "kinds") as ServiceContractKind[];

const CONTRACT = {
  id: true, number: true, name: true, kind: true, startDate: true, endDate: true, ownerId: true, renewalOwnerId: true, customerId: true,
  owner: { select: { name: true } },
  customer: { select: { name: true, accountManagerId: true } },
} satisfies Prisma.ServiceContractSelect;
type ContractRow = Prisma.ServiceContractGetPayload<{ select: typeof CONTRACT }>;
const contractWho = (c: ContractRow): Item["who"] => ({ owner: [c.ownerId], renewalOwner: [c.renewalOwnerId ?? c.ownerId], accountManager: [c.customer.accountManagerId] });
const contractTitle = (c: ContractRow) => `${c.customer.name}: ${c.name}`;
const contractSub = (c: ContractRow, end: string) => [`${serviceContractRef(c.number)}, ${KIND_SHORT[c.kind]}`, end, c.owner ? `owner ${c.owner.name}` : "no owner"].join(", ");

async function contractEnding(params: Params, now: Date): Promise<Found> {
  const steps = many(params, "days").map(Number).sort((a, b) => a - b);
  const today = new Date(isoDay(now));
  const rows = await db.serviceContract.findMany({
    where: { canceledAt: null, renewedBy: null, kind: { in: contractKindsOf(params) }, startDate: { lte: now }, endDate: { gte: today, lte: new Date(today.getTime() + (steps.at(-1) ?? 0) * DAY_MS) } },
    orderBy: [{ endDate: "asc" }, { number: "asc" }],
    select: CONTRACT,
  });
  return {
    items: rows.map((c) => {
      const days = daysTo(c.endDate, now);
      // The nearest step it has come to: 25 days before the end is the 30-day one. A new end date starts over.
      const step = steps.find((d) => days <= d) ?? steps.at(-1)!;
      return {
        key: `${c.id}:${isoDay(c.endDate)}:${step}`,
        title: contractTitle(c),
        sub: contractSub(c, `ends ${dayText(c.endDate)}`),
        tag: days === 0 ? "today" : s(days, "day"),
        tone: days <= 7 ? "red" : days <= 30 ? "amber" : "plain",
        link: `/service-contracts/${c.id}`,
        who: contractWho(c),
        entity: { type: "ServiceContract", id: c.id },
      };
    }),
    headline: (n) => `${s(n, "contract")} about to end`,
    intro: "Not renewed yet. The one that ends first stands at the top.",
    button: { label: "Open the contracts", path: "/service-contracts" },
    contractIds: rows.map((c) => c.id),
  };
}

/** Days between the end of a contract and the start of the next for the next to look like its renewal. */
const RENEWAL_NEAR = 60;

async function contractEnded(params: Params, now: Date): Promise<Found> {
  const within = text(params, "within");
  const today = new Date(isoDay(now));
  const rows = await db.serviceContract.findMany({
    where: { canceledAt: null, renewedBy: null, kind: { in: contractKindsOf(params) }, endDate: { lt: today, ...(within === "all" ? {} : { gte: new Date(today.getTime() - Number(within) * DAY_MS) }) } },
    orderBy: [{ endDate: "desc" }, { number: "asc" }],
    select: CONTRACT,
  });
  // A contract of the same customer and kind that began about when this one ended may be its renewal, only never tied to it.
  const later = rows.length ? await db.serviceContract.findMany({ where: { canceledAt: null, customerId: { in: [...new Set(rows.map((r) => r.customerId))] }, renewedFromId: null, endDate: { gte: today } }, orderBy: { startDate: "asc" }, select: { id: true, number: true, customerId: true, kind: true, startDate: true } }) : [];
  return {
    items: rows.map((c) => {
      const days = -daysTo(c.endDate, now);
      const maybe = later.find((l) => l.customerId === c.customerId && l.kind === c.kind && l.id !== c.id && Math.abs(l.startDate.getTime() - c.endDate.getTime()) <= RENEWAL_NEAR * DAY_MS);
      return {
        key: null,
        title: contractTitle(c),
        sub: `${contractSub(c, `ended ${dayText(c.endDate)}`)}${maybe ? `. ${serviceContractRef(maybe.number)} may be its renewal: tie them together on its page` : ""}`,
        tag: `${s(days, "day")} ago`,
        tone: maybe ? "amber" : "red",
        link: `/service-contracts/${c.id}`,
        who: contractWho(c),
        entity: { type: "ServiceContract", id: c.id },
      };
    }),
    headline: (n) => `${s(n, "contract has", "contracts have")} ended and ${n === 1 ? "is" : "are"} not renewed`,
    intro: "You may be serving these customers without a contract. Renew each one, or cancel it on its page.",
    button: { label: "Open the contracts", path: "/service-contracts" },
  };
}

async function visits(params: Params, now: Date, late: boolean): Promise<Found> {
  const today = new Date(isoDay(now));
  const rows = await db.serviceVisit.findMany({
    where: {
      doneOn: null,
      contract: { canceledAt: null },
      plannedFor: late ? { lt: today, gte: new Date(today.getTime() - 30 * DAY_MS) } : { gte: today, lte: new Date(today.getTime() + Number(text(params, "days")) * DAY_MS) },
    },
    orderBy: [{ plannedFor: "asc" }],
    select: { id: true, plannedFor: true, site: { select: { name: true } }, contract: { select: { ...CONTRACT, visitTeam: true } } },
  });
  return {
    items: rows.map((v) => {
      const days = Math.abs(daysTo(v.plannedFor, now));
      return {
        key: `${v.id}:${isoDay(v.plannedFor)}`,
        title: `${v.contract.customer.name}${v.site && v.site.name !== v.contract.customer.name ? `: ${v.site.name}` : ""}`,
        sub: [`${late ? "was planned for" : "planned for"} ${dayText(v.plannedFor)}`, `${serviceContractRef(v.contract.number)}, ${v.contract.name}`, v.contract.visitTeam ? `team ${v.contract.visitTeam}` : ""].filter(Boolean).join(", "),
        tag: late ? `${s(days, "day")} late` : days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${s(days, "day")}`,
        tone: late ? "red" : days <= 1 ? "amber" : "plain",
        link: `/service-contracts/${v.contract.id}`,
        who: contractWho(v.contract),
        entity: { type: "ServiceContract", id: v.contract.id },
      };
    }),
    headline: (n) => (late ? `${s(n, "site visit was", "site visits were")} not done` : `${s(n, "site visit")} coming up`),
    intro: late ? "The planned day is over and nobody marked them as done." : "Planned in the contracts. Check that someone goes.",
    button: { label: "Open the contracts", path: "/service-contracts" },
  };
}

const REQUEST = {
  id: true, number: true, kind: true, subject: true, createdAt: true, groupId: true, groupSince: true, siteId: true, awaitingSince: true, responseDueAt: true, resolutionDueAt: true, firstRespondedAt: true, isOverdue: true, isResponseOverdue: true, escalationToIds: true,
  requester: { select: { name: true } },
  customer: { select: { name: true, accountManagerId: true } },
  site: { select: { name: true } },
  priority: { select: { name: true } },
  group: { select: { name: true } },
  technician: { select: { id: true, name: true, reportingToId: true } },
} satisfies Prisma.RequestSelect;
type RequestRow = Prisma.RequestGetPayload<{ select: typeof REQUEST }>;
const OPEN = { isDeleted: false, archivedAt: null, mergedIntoId: null, status: { statusType: "IN_PROGRESS" } } satisfies Prisma.RequestWhereInput;
const requestSub = (r: RequestRow) => [[...new Set([r.customer?.name, r.site?.name].filter((x): x is string => Boolean(x)))].join(", ") || r.requester.name, r.priority ? `priority ${r.priority.name}` : "", r.technician ? `with ${r.technician.name}` : r.group ? `in ${r.group.name}, nobody has it` : "nobody has it"].filter(Boolean).join(", ");
const requestWho = (r: RequestRow): Item["who"] => ({ technician: [r.technician?.id], manager: [r.technician?.reportingToId], accountManager: [r.customer?.accountManagerId] });
type Prefixes = { incidentPrefix: string; servicePrefix: string };
const requestItem = (r: RequestRow, prefixes: Prefixes, rest: Pick<Item, "key" | "tag" | "tone"> & Partial<Item>): Item => ({
  title: `${formatRef(r, prefixes)} ${r.subject}`,
  sub: requestSub(r),
  link: `/requests/${r.number}`,
  who: requestWho(r),
  groupId: r.groupId,
  entity: { type: "Request", id: r.id },
  ...rest,
});

/** Calendars by site, each read once. */
function calendars() {
  const known = new Map<string, Promise<BusinessCalendar>>();
  return (siteId: string | null) => {
    const key = siteId ?? "";
    if (!known.has(key)) known.set(key, loadCalendar(siteId));
    return known.get(key)!;
  };
}
/** The moment `minutes` after `from` are over, by working time or by the clock. */
const over = (from: Date, minutes: number, params: Params, cal: BusinessCalendar) => (text(params, "clock") === "work" ? addBusinessMinutes(from, minutes, cal) : new Date(from.getTime() + minutes * 60_000));
const waitedText = (from: Date, now: Date) => {
  const minutes = Math.max(0, Math.round((now.getTime() - from.getTime()) / 60_000));
  return minutes < 90 ? `${minutes} min` : minutes < 2880 ? `${Math.round(minutes / 60)} hours` : `${Math.round(minutes / 1440)} days`;
};

/** At most so many are read at once, the newest first: what is new is never crowded out by what is old. */
const MANY = 2000;

async function unpicked(params: Params, now: Date): Promise<Found> {
  const minutes = Number(text(params, "minutes"));
  const [rows, prefixes, calendar] = [
    await db.request.findMany({ where: { ...OPEN, technicianId: null, editorWaitingSince: null, createdAt: { lte: new Date(now.getTime() - minutes * 60_000) } }, orderBy: { createdAt: "desc" }, take: MANY, select: REQUEST }),
    await getSetting("requests"),
    calendars(),
  ];
  const items: Item[] = [];
  for (const r of rows.reverse()) {
    const from = r.groupSince ?? r.createdAt;
    const at = over(from, minutes, params, await calendar(r.siteId));
    if (at <= now) items.push(requestItem(r, prefixes, { key: `${r.id}:${r.groupId ?? ""}`, at, tag: waitedText(from, now), tone: "amber" }));
  }
  return { items, headline: (n) => (n === 1 ? "Nobody has taken this request yet" : `Nobody has taken ${n} requests yet`), button: { label: "Open the requests", path: "/requests?view=unassigned" } };
}

async function waiting(params: Params, now: Date): Promise<Found> {
  const minutes = Number(text(params, "hours")) * 60;
  const [rows, prefixes, calendar] = [
    await db.request.findMany({ where: { ...OPEN, awaitingSince: { lte: new Date(now.getTime() - minutes * 60_000) } }, orderBy: { awaitingSince: "desc" }, take: MANY, select: REQUEST }),
    await getSetting("requests"),
    calendars(),
  ];
  const items: Item[] = [];
  for (const r of rows.reverse()) {
    const at = over(r.awaitingSince!, minutes, params, await calendar(r.siteId));
    if (at <= now) items.push(requestItem(r, prefixes, { key: `${r.id}:${r.awaitingSince!.toISOString()}`, at, tag: waitedText(r.awaitingSince!, now), tone: "amber" }));
  }
  return { items, headline: (n) => (n === 1 ? "A customer is waiting for an answer" : `${n} customers are waiting for an answer`), button: { label: "Open the requests", path: "/requests?view=awaiting" } };
}

async function late(params: Params, now: Date, since: Date | null): Promise<Found> {
  const what = many(params, "what");
  // Only what fell due since then can be news.
  const due = { lt: now, ...(since ? { gte: since } : {}) };
  const passed = (at: Date | null) => at !== null && at < now && (!since || at >= since);
  const [rows, prefixes] = await Promise.all([
    db.request.findMany({
      where: { ...OPEN, OR: [...(what.includes("resolution") ? [{ isOverdue: true, resolutionDueAt: due }] : []), ...(what.includes("response") ? [{ isResponseOverdue: true, firstRespondedAt: null, responseDueAt: due }] : [])] },
      orderBy: { createdAt: "desc" },
      take: MANY,
      select: REQUEST,
    }),
    getSetting("requests"),
  ]);
  return {
    items: rows.reverse().flatMap((r) => {
      const out: Item[] = [];
      const line = (kind: "resolution" | "response", due: Date) => out.push(requestItem(r, prefixes, { key: `${r.id}:${kind}:${due.toISOString()}`, at: due, tag: `${waitedText(due, now)} late`, tone: "red", says: [kind === "resolution" ? `It should have been solved by ${formatDateTime(due)}.` : `The first answer was due by ${formatDateTime(due)}.`] }));
      if (what.includes("resolution") && r.isOverdue && passed(r.resolutionDueAt)) line("resolution", r.resolutionDueAt!);
      else if (what.includes("response") && r.isResponseOverdue && !r.firstRespondedAt && passed(r.responseDueAt)) line("response", r.responseDueAt!);
      return out;
    }),
    headline: (n) => (n === 1 ? "This request is late" : `${n} requests are late`),
    button: { label: "Open the requests", path: "/requests" },
  };
}

const BY_PERSON = ["request.escalated", "request.escalated_by_technician", "request.escalation_passed"];

/** Escalations as the history has them: who pressed Escalate, a manager passing it on, and the clock of an SLA. */
async function escalations(params: Params, now: Date, since: Date | null): Promise<Found> {
  const by = many(params, "by");
  const second = text(params, "from") === "2";
  // Without a moment to start from (a look at what there is now) the last week shows what it would be like.
  const from = since ?? new Date(now.getTime() - 7 * DAY_MS);
  const entries = await db.auditLog.findMany({
    where: { entityType: "Request", action: { in: [...BY_PERSON, "sla.escalated"] }, createdAt: { gte: from, lte: now } },
    orderBy: { createdAt: "desc" },
    take: MANY,
    select: { id: true, action: true, entityId: true, createdAt: true, changes: true, actorType: true, actor: { select: { name: true } } },
  });
  // The newest were read; they are told in the order they happened.
  entries.reverse();
  const ids = [...new Set(entries.map((e) => e.entityId).filter((x): x is string => Boolean(x)))];
  const [rows, prefixes] = await Promise.all([db.request.findMany({ where: { ...OPEN, id: { in: ids } }, select: REQUEST }), getSetting("requests")]);
  const items: Item[] = [];
  for (const e of entries) {
    const r = rows.find((x) => x.id === e.entityId);
    if (!r) continue;
    const data = (e.changes ?? {}) as { reason?: string; to?: string; level?: number; kind?: string };
    const clock = e.action === "sla.escalated";
    // The desk acts for the clock when a level goes to the manager: the person's kind of entry, made by the system.
    const byClock = clock || e.actorType === "system";
    if (!by.includes(byClock ? "clock" : "person")) continue;
    // Both entries of one step stand within the same moment: the one with a reason is told.
    if (clock && entries.some((x) => x !== e && x.entityId === e.entityId && BY_PERSON.includes(x.action) && Math.abs(x.createdAt.getTime() - e.createdAt.getTime()) < 60_000)) continue;
    const level = e.action === "request.escalation_passed" ? 2 : (data.level ?? 1);
    if (second && level < 2) continue;
    items.push(
      requestItem(r, prefixes, {
        key: e.id,
        at: e.createdAt,
        tag: level > 1 ? `level ${level}` : "first",
        tone: "red",
        requestId: r.id,
        told: r.escalationToIds,
        says: [
          clock
            ? `The ${data.kind === "RESPONSE" ? "first answer" : "solution"} is late: the desk escalated it by itself (level ${level}).`
            : `${level > 1 ? "Passed on" : "Escalated"} by ${byClock ? "the desk" : (e.actor?.name ?? "someone")}${data.to ? ` to ${data.to}` : ""}.${data.reason ? ` Reason: ${data.reason}` : ""}`,
        ],
      }),
    );
  }
  // Two steps of one request that came together are one mail: the newest step, with both told in words.
  const newest = new Map<string, Item>();
  for (const i of items) {
    const before = newest.get(i.requestId!);
    newest.delete(i.requestId!);
    newest.set(i.requestId!, before ? { ...i, also: [...(before.also ?? []), before.key!], says: [...before.says!, ...i.says!] } : i);
  }
  return { items: [...newest.values()], headline: (n) => (n === 1 ? "A request is escalated" : `${n} requests are escalated`), span: "in the last 7 days", button: { label: "Open the requests", path: "/requests?view=escalated" } };
}

async function repeats(params: Params, now: Date): Promise<Found> {
  const least = Number(text(params, "count"));
  const days = Number(text(params, "days"));
  const where = { isDeleted: false, mergedIntoId: null, createdAt: { gte: new Date(now.getTime() - days * DAY_MS) }, siteId: { not: null } } satisfies Prisma.RequestWhereInput;
  const [bySite, byCategory] = await Promise.all([db.request.groupBy({ by: ["siteId"], where, _count: { _all: true } }), db.request.groupBy({ by: ["siteId", "categoryId"], where: { ...where, categoryId: { not: null } }, _count: { _all: true } })]);
  const busy = bySite.filter((b) => b._count._all >= least).sort((a, b) => b._count._all - a._count._all).slice(0, 50);
  const [sites, categories] = await Promise.all([
    db.site.findMany({ where: { id: { in: busy.map((b) => b.siteId!) } }, select: { id: true, name: true, customer: { select: { name: true, accountManagerId: true } } } }),
    db.category.findMany({ where: { id: { in: [...new Set(byCategory.map((c) => c.categoryId!))] } }, select: { id: true, name: true } }),
  ]);
  return {
    items: busy.flatMap((b) => {
      const site = sites.find((x) => x.id === b.siteId);
      if (!site) return [];
      const top = byCategory.filter((c) => c.siteId === b.siteId).sort((x, y) => y._count._all - x._count._all)[0];
      const name = categories.find((c) => c.id === top?.categoryId)?.name;
      return [
        {
          key: null,
          title: [site.customer?.name, site.name].filter((v, i, all) => v && all.indexOf(v) === i).join(": "),
          sub: top && name ? `most often ${name} (${top._count._all})` : "no category set",
          tag: s(b._count._all, "request"),
          tone: "amber" as const,
          link: "/requests?view=all",
          who: { accountManager: [site.customer?.accountManagerId] },
        },
      ];
    }),
    headline: (n) => `${s(n, "site keeps", "sites keep")} having trouble: ${least} or more requests in ${days} days`,
    intro: "Many requests from one site often have one cause.",
    button: { label: "Open the requests", path: "/requests" },
  };
}

async function unhappy(params: Params, now: Date, since: Date | null): Promise<Found> {
  const most = Number(text(params, "score"));
  const [rows, prefixes] = await Promise.all([
    db.surveyResponse.findMany({
      where: { respondedAt: { gte: since ?? new Date(now.getTime() - 30 * DAY_MS), lte: now }, score: { lte: most }, request: { isDeleted: false } },
      orderBy: { respondedAt: "desc" },
      take: MANY,
      select: { id: true, respondedAt: true, score: true, comment: true, request: { select: REQUEST } },
    }),
    getSetting("requests"),
  ]);
  return {
    items: rows.reverse().map((r) =>
      requestItem(r.request, prefixes, {
        key: r.id,
        at: r.respondedAt!,
        sub: [r.request.requester.name, r.request.customer?.name, r.request.technician ? `solved by ${r.request.technician.name}` : ""].filter(Boolean).join(", "),
        tag: `${Number(r.score!.toFixed(1))} of 5`,
        tone: "red",
        says: [r.comment ? `They wrote: ${r.comment}` : "They left no comment."],
      }),
    ),
    headline: (n) => (n === 1 ? "A customer is not happy" : `${n} customers are not happy`),
    span: "in the last 30 days",
    button: { label: "Open the requests", path: "/requests" },
  };
}

/** Where passwords are due, and what people who left still know: numbers and sites, never a login's name. */
async function passwords(now: Date): Promise<Found> {
  const [rows, gone] = await Promise.all([
    db.credential.findMany({ where: { isArchived: false, rotateEveryDays: { not: null } }, select: { rotateEveryDays: true, passwordChangedAt: true, siteId: true, site: { select: { name: true } }, customer: { select: { name: true } } } }),
    leavers(),
  ]);
  const due = new Map<string, { title: string; siteId: string | null; n: number }>();
  for (const r of rows.filter((x) => changeDue(x, now))) {
    const title = [r.customer?.name, r.site?.name].filter((v, i, all) => v && all.indexOf(v) === i).join(": ") || "No site";
    const at = due.get(title) ?? { title, siteId: r.siteId, n: 0 };
    at.n++;
    due.set(title, at);
  }
  const items: Item[] = [
    ...gone.filter((g) => g.toChange.length).map((g): Item => ({ key: null, title: `${g.name} has left`, sub: "passwords they still know", tag: `${g.toChange.length} to change`, tone: "red", link: `/admin/password-manager/access/${g.id}`, who: {} })),
    ...[...due.values()].sort((a, b) => b.n - a.n).map((d): Item => ({ key: null, title: d.title, sub: "past the date they should be changed", tag: `${d.n} due`, tone: "amber", link: d.siteId ? `/passwords?site=${d.siteId}` : "/passwords", who: {} })),
  ];
  return { items, headline: () => "Passwords that must be changed", intro: "Numbers only: a password is never in a mail.", button: { label: "Open Passwords", path: "/passwords" } };
}

async function summary(now: Date): Promise<Found> {
  const today = new Date(isoDay(now));
  const day = new Date(now.getTime() - DAY_MS);
  const [open, unassigned, overdue, escalated, waitingNow, created, closed, ending, ended, visitsSoon, visitsLate] = await Promise.all([
    db.request.count({ where: OPEN }),
    db.request.count({ where: { ...OPEN, technicianId: null } }),
    db.request.count({ where: { ...OPEN, OR: [{ isOverdue: true }, { isResponseOverdue: true, firstRespondedAt: null }] } }),
    db.request.count({ where: { ...OPEN, escalationRaisedAt: { not: null } } }),
    db.request.count({ where: { ...OPEN, awaitingSince: { not: null } } }),
    db.request.count({ where: { isDeleted: false, createdAt: { gte: day } } }),
    db.request.count({ where: { isDeleted: false, OR: [{ resolvedAt: { gte: day } }, { closedAt: { gte: day }, resolvedAt: null }] } }),
    db.serviceContract.count({ where: { canceledAt: null, renewedBy: null, endDate: { gte: today, lte: new Date(today.getTime() + 30 * DAY_MS) } } }),
    db.serviceContract.count({ where: { canceledAt: null, renewedBy: null, endDate: { lt: today, gte: new Date(today.getTime() - 365 * DAY_MS) } } }),
    db.serviceVisit.count({ where: { doneOn: null, contract: { canceledAt: null }, plannedFor: { gte: today, lte: new Date(today.getTime() + 7 * DAY_MS) } } }),
    db.serviceVisit.count({ where: { doneOn: null, contract: { canceledAt: null }, plannedFor: { lt: today, gte: new Date(today.getTime() - 30 * DAY_MS) } } }),
  ]);
  const line = (title: string, sub: string, n: number, link: string, tone: Item["tone"] = "plain"): Item => ({ key: null, title, sub, tag: String(n), tone: n ? tone : "green", link, who: {} });
  return {
    items: [
      line("Escalated now", "need a decision today", escalated, "/requests?view=escalated", "red"),
      line("Late", "past the time promised to the customer", overdue, "/requests?view=overdue", "red"),
      line("Customers waiting for an answer", "they wrote last", waitingNow, "/requests?view=awaiting", "amber"),
      line("Nobody has it yet", "open and not given to a technician", unassigned, "/requests?view=unassigned", "amber"),
      line("Open requests", `${created} new and ${closed} solved since this time yesterday`, open, "/requests"),
      line("Contracts ending in 30 days", "not renewed yet", ending, "/service-contracts", "amber"),
      line("Contracts ended this year", "and not renewed", ended, "/service-contracts", "red"),
      line("Site visits in the next 7 days", visitsLate ? `${s(visitsLate, "earlier visit")} not done` : "none missed", visitsSoon, "/service-contracts", visitsLate ? "amber" : "plain"),
    ],
    headline: () => `Good morning: ${escalated ? `${s(escalated, "escalation")}, ` : ""}${overdue} late, ${open} open`,
    intro: "Where the desk stands now.",
    button: { label: "Open the dashboard", path: "/dashboard" },
  };
}

/** What a kind finds now. `since`: for what is told at once, the moment from which it is news; null for a look at what there is. */
export async function collect(kind: AutomationKind, params: Params, now: Date, since: Date | null): Promise<Found> {
  switch (kind.key) {
    case "contract.ending": return contractEnding(params, now);
    case "contract.ended": return contractEnded(params, now);
    case "visit.coming": return visits(params, now, false);
    case "visit.late": return visits(params, now, true);
    case "escalation.raised": return escalations(params, now, since);
    case "request.unpicked": return unpicked(params, now);
    case "request.waiting": return waiting(params, now);
    case "request.late": return late(params, now, since);
    case "request.repeat": return repeats(params, now);
    case "feedback.low": return unhappy(params, now, since);
    case "password.due": return passwords(now);
    case "summary.daily": return summary(now);
    default: throw new Error(`Unknown automation "${kind.key}".`);
  }
}
