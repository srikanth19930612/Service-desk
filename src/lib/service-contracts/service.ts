// Phase 423: service contracts held with customers (AMC, CMC, O&M). The only code that creates or
// changes them, plans their visits, and decides which contract a request falls under. Server
// only; the rules about dates are in ./terms (pure). They are governed by the "contracts" right,
// as vendor contracts are: no new right, so a desk that is already running needs no new role.
import { Prisma } from "@/generated/prisma/client";
import { contractKindsAutomated, visitsAutomated } from "@/lib/automation-manager/engine";
import { dayText } from "@/lib/history-values";
import { audit } from "@/lib/audit";
import { db, within } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { scopeFor } from "@/lib/permissions";
import type { ScopedUser } from "@/lib/requests/scope";
import {
  DAY_MS,
  MAX_PLANNED_VISITS,
  VISIT_DUE_DAYS,
  VISIT_FREQUENCY,
  cycleDates,
  inForce,
  inForceWindow,
  isoDay,
  planVisits,
  serviceContractRef,
  serviceContractState,
  supportClock,
  type InvoiceTiming,
  type LabourCover,
  type RenewalMethod,
  type ServiceBilling,
  type ServiceContractKind,
  type SparesCover,
  type SupportHours,
  type TicketIntake,
  type VisitFrequency,
} from "./terms";

type Tx = Prisma.TransactionClient | typeof db;

/** The contracts a person may do `action` on: all of them, or the ones they own or made. Null: none. */
export function serviceContractWhereFor(user: ScopedUser, action: string): Prisma.ServiceContractWhereInput | null {
  const scope = scopeFor(user.grants, "contracts", action);
  if (!scope) return null;
  return scope === "ALL" ? {} : { OR: [{ ownerId: user.id }, { createdById: user.id }] };
}

/**
 * The contract a request falls under: one of its customer's that is in force at that moment and
 * covers its site. A contract that lists the site comes before one for every site; then the one
 * that started last. A request with no site falls under a contract for every site only.
 */
export async function contractForRequest(tx: Tx, customerId: string | null | undefined, siteId: string | null | undefined, at: Date): Promise<string | null> {
  if (!customerId) return null;
  const { startsBy, endsFrom } = inForceWindow(at);
  const rows = await tx.serviceContract.findMany({
    where: { customerId, startDate: { lte: startsBy }, endDate: { gte: endsFrom }, OR: [{ allSites: true }, ...(siteId ? [{ sites: { some: { siteId } } }] : [])] },
    select: { id: true, number: true, startDate: true, endDate: true, canceledAt: true, allSites: true },
  });
  const live = rows.filter((c) => inForce(c, at));
  live.sort((a, b) => Number(a.allSites) - Number(b.allSites) || b.startDate.getTime() - a.startDate.getTime() || b.number - a.number);
  return live[0]?.id ?? null;
}

export type ServiceContractInput = {
  name: string;
  kind: ServiceContractKind;
  customerRef?: string | null;
  customerId: string;
  description?: string | null;
  startDate: Date;
  endDate: Date;
  value?: string | number | null;
  billing?: ServiceBilling | null;
  visitsPerYear: number;
  allSites: boolean;
  siteIds: string[];
  slaIds: string[];
  ownerId?: string | null;
  notifyDaysBefore: number;
} & ContractFormInput;

export type ContractTargetInput = { priorityId: string; responseMinutes: number; onsiteMinutes?: number | null; resolutionMinutes: number };
export type ContractAssetInput = { siteId?: string | null; system: string; item: string; quantity: number; serials?: string | null };

/**
 * Phase 429: what the six-step form adds. All optional: a part left out (undefined) keeps what the
 * contract has, so a caller that knows only the terms above changes only those.
 */
export type ContractFormInput = {
  contractNo?: string | null;
  agreementUrl?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  spareParts?: SparesCover | null;
  labourTravel?: LabourCover | null;
  includedServices?: string | null;
  exclusions?: string | null;
  supportHours?: SupportHours | null;
  serviceTimeZone?: string | null;
  ticketIntake?: TicketIntake | null;
  uptimeTarget?: string | number | null;
  escalationNotes?: string | null;
  slaExceptions?: string | null;
  /** Response and resolution minutes by priority; each becomes an SLA of the contract. */
  targets?: ContractTargetInput[];
  /** Visits by cycle from `firstVisitOn`; null plans `visitsPerYear` evenly, as before. */
  visitFrequency?: VisitFrequency | null;
  firstVisitOn?: Date | null;
  visitTeam?: string | null;
  visitPerSite?: boolean;
  visitChecklist?: string | null;
  engineersPerShift?: number | null;
  shiftsPerDay?: number | null;
  roster?: string | null;
  gstRate?: string | number | null;
  invoiceTiming?: InvoiceTiming | null;
  paymentDays?: number | null;
  billingNotes?: string | null;
  renewalMethod?: RenewalMethod | null;
  renewalOwnerId?: string | null;
  noticeDays?: number | null;
  renewalNotes?: string | null;
  /** By site id, for the sites listed: where the work is done and whom to ask for. */
  siteDetails?: Record<string, { address?: string | null; contact?: string | null }>;
  /** The equipment covered, in the order shown. */
  assets?: ContractAssetInput[];
};
export type ServiceContractResult = { ok: true; id: string } | { error: string; fieldErrors: Record<string, string[]> };

const refused = (field: string, message: string): ServiceContractResult => ({ error: "Check the highlighted fields.", fieldErrors: { [field]: [message] } });

async function nextNumber(tx: Tx): Promise<number> {
  const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('service_contract_number_seq')`;
  return Number(nextval);
}

/**
 * Plans the visits not yet done again, evenly over the term. Visits already done stay and count
 * towards the number promised. With one covered site the visits are at it; with several the site
 * is chosen on each visit.
 */
type Planned = { id: string; customerId: string; startDate: Date; endDate: Date; visitsPerYear: number; allSites: boolean; visitFrequency: string | null; firstVisitOn: Date | null; visitPerSite: boolean };

/** The months between a contract's visit cycles; null when its visits are a number a year, spread evenly. */
const cycleMonths = (c: { visitFrequency: string | null; firstVisitOn: Date | null }) =>
  c.firstVisitOn && c.visitFrequency && c.visitFrequency in VISIT_FREQUENCY ? VISIT_FREQUENCY[c.visitFrequency as VisitFrequency].months : null;

/**
 * Phase 429: with a visit frequency the visits follow the cycles from the first planned visit:
 * one at each covered site in each cycle, or one a cycle. Without, they are spread evenly (Phase
 * 423). A visit already done stands for the earliest planned one at its site, else the earliest.
 */
async function planAgain(tx: Tx, c: Planned) {
  const done = await tx.serviceVisit.findMany({ where: { contractId: c.id, doneOn: { not: null } }, orderBy: { plannedFor: "asc" }, select: { siteId: true } });
  await tx.serviceVisit.deleteMany({ where: { contractId: c.id, doneOn: null } });
  const listed = (await tx.serviceContractSite.findMany({ where: { contractId: c.id }, orderBy: { site: { name: "asc" } }, select: { siteId: true } })).map((s) => s.siteId);
  const only = listed.length === 1 ? listed[0] : null;
  const months = cycleMonths(c);
  let plan: { plannedFor: Date; siteId: string | null }[];
  if (months && c.firstVisitOn) {
    let at: (string | null)[] = [only];
    if (c.visitPerSite) {
      const sites = c.allSites ? (await tx.site.findMany({ where: { customerId: c.customerId, isActive: true }, orderBy: { name: "asc" }, select: { id: true } })).map((s) => s.id) : listed;
      if (sites.length) at = sites;
    }
    plan = cycleDates(c.firstVisitOn, c.endDate, months).flatMap((plannedFor) => at.map((siteId) => ({ plannedFor, siteId })));
  } else {
    plan = planVisits(c.startDate, c.endDate, c.visitsPerYear).map((plannedFor) => ({ plannedFor, siteId: only }));
  }
  for (const d of done) {
    if (!plan.length) break;
    const i = plan.findIndex((p) => p.siteId === d.siteId);
    plan.splice(i < 0 ? 0 : i, 1);
  }
  if (plan.length) await tx.serviceVisit.createMany({ data: plan.slice(0, MAX_PLANNED_VISITS).map((p) => ({ contractId: c.id, ...p })) });
}

/** A name no other SLA has, for the SLA a contract keeps for one priority: "SC-12 High". */
async function ownSlaName(tx: Tx, base: string, ownId: string | null): Promise<string> {
  for (const name of [base, `${base} (contract)`]) {
    const taken = await tx.sla.findUnique({ where: { name }, select: { id: true } });
    if (!taken || taken.id === ownId) return name;
  }
  return `${base} (${Date.now().toString(36)})`;
}

/**
 * Phase 429: keeps one SLA for each of the contract's priority targets. The SLA asks for that
 * priority, carries the response and resolution minutes and runs by the contract's support hours;
 * it belongs to the contract (`ownerContractId`), so it applies only to requests under it and goes
 * when the contract does. Escalations added to it under Setup stay: only its terms are written.
 */
async function syncTargets(tx: Tx, c: { id: string; number: number; supportHours: string | null }, targets: ContractTargetInput[]) {
  const ref = serviceContractRef(c.number);
  const had = await tx.serviceContractTarget.findMany({ where: { contractId: c.id } });
  const wanted = new Set(targets.map((t) => t.priorityId));
  const gone = had.filter((t) => !wanted.has(t.priorityId));
  if (gone.length) {
    const slaIds = gone.flatMap((t) => (t.slaId ? [t.slaId] : []));
    await tx.serviceContractTarget.deleteMany({ where: { contractId: c.id, priorityId: { in: gone.map((t) => t.priorityId) } } });
    // Requests that got their due times from it keep them.
    if (slaIds.length) await tx.sla.deleteMany({ where: { id: { in: slaIds }, ownerContractId: c.id } });
  }
  const names = new Map((await tx.priority.findMany({ where: { id: { in: [...wanted] } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
  const clock = supportClock(c.supportHours as SupportHours | null);
  for (const t of targets) {
    const before = had.find((x) => x.priorityId === t.priorityId);
    const kept = before?.slaId ? await tx.sla.findFirst({ where: { id: before.slaId, ownerContractId: c.id }, select: { id: true } }) : null;
    const terms = {
      name: await ownSlaName(tx, `${ref} ${names.get(t.priorityId) ?? "priority"}`, kept?.id ?? null),
      criteria: { match: "all", conditions: [{ field: "priorityId", operator: "is", value: t.priorityId }] },
      responseMinutes: t.responseMinutes,
      resolutionMinutes: t.resolutionMinutes,
      ...clock,
    };
    const sla = kept
      ? await tx.sla.update({ where: { id: kept.id }, data: terms, select: { id: true } })
      : await tx.sla.create({ data: { ...terms, description: `Kept by service contract ${ref}: its times and hours are set on the contract.`, ownerContractId: c.id }, select: { id: true } });
    const row = { responseMinutes: t.responseMinutes, onsiteMinutes: t.onsiteMinutes ?? null, resolutionMinutes: t.resolutionMinutes, slaId: sla.id };
    await tx.serviceContractTarget.upsert({ where: { contractId_priorityId: { contractId: c.id, priorityId: t.priorityId } }, create: { contractId: c.id, priorityId: t.priorityId, ...row }, update: row });
  }
}

/** Text as it is stored: trimmed, null when empty; undefined (left out) stays undefined so the column is not touched. */
const kept = (v: string | null | undefined, max = 4000) => (v === undefined ? undefined : v?.trim().slice(0, max) || null);
/** A percentage as it is stored; "bad" when it is not one. */
function percent(v: string | number | null | undefined): Prisma.Decimal | null | undefined | "bad" {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? new Prisma.Decimal(n.toFixed(2)) : "bad";
}

/**
 * Creates a contract (id null) or changes one. Changing its term or its visits a year plans the
 * visits not yet done again. Inside a caller's own transaction (`outer`, Phase 460) a refusal
 * writes nothing, and the caller decides whether the rest goes on.
 */
export async function saveServiceContract(actorId: string, id: string | null, input: ServiceContractInput, outer?: Prisma.TransactionClient): Promise<ServiceContractResult> {
  if (input.endDate.getTime() < input.startDate.getTime()) return refused("endDate", "The end date is before the start date.");
  const amount = input.value === null || input.value === undefined || input.value === "" ? null : Number(input.value);
  if (amount !== null && (!Number.isFinite(amount) || amount < 0 || amount >= 1e12)) return refused("value", "Enter an amount such as 125000.00.");
  const siteIds = input.allSites ? [] : [...new Set(input.siteIds)];
  if (!input.allSites && !siteIds.length) return refused("siteIds", "Tick the sites it covers, or choose every site.");
  const slaIds = [...new Set(input.slaIds)];
  // Phase 429: the parts the six-step form adds.
  const agreementUrl = kept(input.agreementUrl, 500);
  if (agreementUrl && !/^https?:\/\/[^\s]+$/i.test(agreementUrl)) return refused("agreementUrl", "Enter a link that starts with https://.");
  const contactEmail = kept(input.contactEmail, 200);
  if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) return refused("contactEmail", "Enter a mail address such as name@example.com.");
  const uptimeTarget = percent(input.uptimeTarget);
  if (uptimeTarget === "bad") return refused("uptimeTarget", "Enter a percentage from 0 to 100, such as 99.5.");
  const gstRate = percent(input.gstRate);
  if (gstRate === "bad") return refused("gstRate", "Enter a percentage from 0 to 100, such as 18.");
  const targets = input.targets;
  if (targets) {
    if (new Set(targets.map((t) => t.priorityId)).size !== targets.length) return refused("targets", "Each priority has one target.");
    for (const t of targets) {
      const whole = (n: number | null | undefined) => typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 5_256_000;
      if (!whole(t.responseMinutes) || !whole(t.resolutionMinutes) || (t.onsiteMinutes != null && !whole(t.onsiteMinutes))) return refused("targets", "Enter each time in whole minutes, such as 240.");
      if (t.responseMinutes > t.resolutionMinutes) return refused("targets", "A response time cannot be longer than its resolution time.");
    }
  }
  const assets = input.assets?.map((a) => ({ siteId: a.siteId || null, system: a.system.trim().slice(0, 100), item: a.item.trim().slice(0, 300), quantity: a.quantity, serials: a.serials?.trim().slice(0, 4000) || null }));
  if (assets?.some((a) => !a.system || !a.item)) return refused("assets", "Each equipment group needs its system and its make, model or service.");
  if (assets?.some((a) => !Number.isInteger(a.quantity) || a.quantity < 1 || a.quantity > 1_000_000)) return refused("assets", "Enter each quantity as a whole number, 1 or more.");
  if (assets && assets.length > 200) return refused("assets", "A contract lists up to 200 equipment groups. Group identical equipment by site and model.");
  for (const [field, n, max] of [["engineersPerShift", input.engineersPerShift, 1000], ["shiftsPerDay", input.shiftsPerDay, 24], ["paymentDays", input.paymentDays, 3650], ["noticeDays", input.noticeDays, 3650]] as const) {
    if (n != null && (!Number.isInteger(n) || n < 0 || n > max)) return refused(field, `Enter a whole number from 0 to ${max}.`);
  }

  return within(outer, async (tx) => {
    const current = id ? await tx.serviceContract.findUnique({ where: { id }, include: { _count: { select: { requests: true } } } }) : null;
    if (id && !current) return refused("name", "This contract no longer exists.");
    const customer = await tx.customer.findUnique({ where: { id: input.customerId }, select: { id: true, name: true, isActive: true, accountManagerId: true } });
    if (!customer) return refused("customerId", "Choose a customer.");
    if (!current && !customer.isActive) return refused("customerId", "This customer is switched off.");
    if (current && current.customerId !== customer.id && current._count.requests) return refused("customerId", "Requests are already marked with this contract, so its customer stays.");
    if (siteIds.length && (await tx.site.count({ where: { id: { in: siteIds }, customerId: customer.id } })) !== siteIds.length) return refused("siteIds", `Choose sites of ${customer.name}.`);
    if (slaIds.length && (await tx.sla.count({ where: { id: { in: slaIds } } })) !== slaIds.length) return refused("slaIds", "Choose SLAs from the list.");
    const ownerId = input.ownerId || null;
    if (ownerId && ownerId !== current?.ownerId && !(await tx.user.findFirst({ where: { id: ownerId, userType: "TECHNICIAN", isActive: true }, select: { id: true } }))) {
      return refused("ownerId", "Choose one of the technicians.");
    }
    const renewalOwnerId = input.renewalOwnerId === undefined ? undefined : input.renewalOwnerId || null;
    if (renewalOwnerId && renewalOwnerId !== current?.renewalOwnerId && !(await tx.user.findFirst({ where: { id: renewalOwnerId, userType: "TECHNICIAN", isActive: true }, select: { id: true } }))) {
      return refused("renewalOwnerId", "Choose one of the technicians.");
    }
    if (targets?.length && (await tx.priority.count({ where: { id: { in: targets.map((t) => t.priorityId) } } })) !== targets.length) return refused("targets", "Choose priorities from the list.");
    const assetSites = [...new Set((assets ?? []).flatMap((a) => (a.siteId ? [a.siteId] : [])))];
    if (assetSites.length && (await tx.site.count({ where: { id: { in: assetSites }, customerId: customer.id } })) !== assetSites.length) return refused("assets", `Choose sites of ${customer.name} for the equipment.`);

    // Visits by cycle need the first visit, inside the term; a plan too long to keep is refused before anything is written.
    const visitFrequency = input.visitFrequency === undefined ? (current?.visitFrequency ?? null) : input.visitFrequency;
    const firstVisitOn = input.firstVisitOn === undefined ? (current?.firstVisitOn ?? null) : input.firstVisitOn;
    const visitPerSite = input.visitPerSite ?? current?.visitPerSite ?? true;
    const months = cycleMonths({ visitFrequency, firstVisitOn: firstVisitOn ?? input.startDate });
    if (visitFrequency && !months) return refused("visitFrequency", "Choose a visit frequency from the list.");
    if (months) {
      if (!firstVisitOn) return refused("firstVisitOn", "Enter the day of the first planned visit.");
      if (firstVisitOn.getTime() < input.startDate.getTime() || firstVisitOn.getTime() > input.endDate.getTime()) {
        return refused("firstVisitOn", `Choose a day inside the term, ${isoDay(input.startDate)} to ${isoDay(input.endDate)}.`);
      }
      const places = !visitPerSite ? 1 : input.allSites ? await tx.site.count({ where: { customerId: customer.id, isActive: true } }) : siteIds.length;
      if (cycleDates(firstVisitOn, input.endDate, months).length * Math.max(1, places) > MAX_PLANNED_VISITS) {
        return refused("visitFrequency", `That plans more than ${MAX_PLANNED_VISITS} visits. Choose one visit a cycle, a longer cycle or a shorter term.`);
      }
    }
    const listedBefore = current ? (await tx.serviceContractSite.findMany({ where: { contractId: current.id }, select: { siteId: true } })).map((s) => s.siteId).sort() : [];

    const extra = {
      contractNo: kept(input.contractNo, 100),
      agreementUrl,
      contactName: kept(input.contactName, 200),
      contactEmail,
      contactPhone: kept(input.contactPhone, 60),
      spareParts: input.spareParts,
      labourTravel: input.labourTravel,
      includedServices: kept(input.includedServices),
      exclusions: kept(input.exclusions),
      supportHours: input.supportHours,
      serviceTimeZone: kept(input.serviceTimeZone, 60),
      ticketIntake: input.ticketIntake,
      uptimeTarget,
      escalationNotes: kept(input.escalationNotes),
      slaExceptions: kept(input.slaExceptions),
      visitFrequency,
      firstVisitOn: months ? firstVisitOn : null,
      visitTeam: kept(input.visitTeam, 200),
      visitPerSite,
      visitChecklist: kept(input.visitChecklist),
      engineersPerShift: input.engineersPerShift,
      shiftsPerDay: input.shiftsPerDay,
      roster: kept(input.roster),
      gstRate,
      invoiceTiming: input.invoiceTiming,
      paymentDays: input.paymentDays,
      billingNotes: kept(input.billingNotes),
      renewalMethod: input.renewalMethod,
      renewalOwnerId,
      noticeDays: input.noticeDays,
      renewalNotes: kept(input.renewalNotes),
    };
    const data = {
      name: input.name.trim(),
      kind: input.kind,
      customerRef: input.customerRef?.trim() || null,
      customerId: customer.id,
      description: input.description?.trim() || null,
      startDate: input.startDate,
      endDate: input.endDate,
      value: amount === null ? null : new Prisma.Decimal(amount.toFixed(2)),
      billing: input.billing ?? null,
      visitsPerYear: input.visitsPerYear,
      allSites: input.allSites,
      notifyDaysBefore: input.notifyDaysBefore,
    };
    const contract = current
      ? await tx.serviceContract.update({ where: { id: current.id }, data: { ...data, ...extra, ownerId } })
      : // Nobody chosen: the customer's account manager looks after it, else whoever made it.
        await tx.serviceContract.create({ data: { ...data, ...extra, number: await nextNumber(tx), createdById: actorId, ownerId: ownerId ?? customer.accountManagerId ?? actorId } });

    await tx.serviceContractSite.deleteMany({ where: { contractId: contract.id, siteId: { notIn: siteIds } } });
    if (siteIds.length) await tx.serviceContractSite.createMany({ data: siteIds.map((siteId) => ({ contractId: contract.id, siteId })), skipDuplicates: true });
    if (input.siteDetails) {
      for (const siteId of siteIds) {
        const d = input.siteDetails[siteId];
        if (d) await tx.serviceContractSite.update({ where: { contractId_siteId: { contractId: contract.id, siteId } }, data: { address: kept(d.address, 500), contact: kept(d.contact, 200) } });
      }
    }
    await tx.serviceContractSla.deleteMany({ where: { contractId: contract.id, slaId: { notIn: slaIds } } });
    if (slaIds.length) await tx.serviceContractSla.createMany({ data: slaIds.map((slaId) => ({ contractId: contract.id, slaId })), skipDuplicates: true });
    // The SLAs of the targets: written again even when only the support hours changed, since their clock follows them.
    const wanted = targets ?? (current ? await tx.serviceContractTarget.findMany({ where: { contractId: contract.id }, select: { priorityId: true, responseMinutes: true, onsiteMinutes: true, resolutionMinutes: true } }) : []);
    if (targets || wanted.length) await syncTargets(tx, contract, wanted);
    if (assets) {
      await tx.serviceContractAsset.deleteMany({ where: { contractId: contract.id } });
      if (assets.length) await tx.serviceContractAsset.createMany({ data: assets.map((a, sortOrder) => ({ contractId: contract.id, ...a, sortOrder })) });
    }

    const day = (d: Date | null | undefined) => d?.getTime() ?? null;
    const cycles = Boolean(cycleMonths(contract));
    const termChanged =
      !current ||
      current.visitsPerYear !== data.visitsPerYear ||
      current.startDate.getTime() !== data.startDate.getTime() ||
      current.endDate.getTime() !== data.endDate.getTime() ||
      current.visitFrequency !== contract.visitFrequency ||
      day(current.firstVisitOn) !== day(contract.firstVisitOn) ||
      // By cycle, the sites decide where the visits are.
      (cycles && (current.visitPerSite !== contract.visitPerSite || current.allSites !== contract.allSites || listedBefore.join() !== [...siteIds].sort().join()));
    if (termChanged) await planAgain(tx, contract);
    await audit(
      {
        actorId,
        action: current ? "update" : "create",
        entityType: "ServiceContract",
        entityId: contract.id,
        changes: {
          ...data,
          ...extra,
          value: amount,
          uptimeTarget: uptimeTarget?.toNumber(),
          gstRate: gstRate?.toNumber(),
          startDate: isoDay(data.startDate),
          endDate: isoDay(data.endDate),
          firstVisitOn: contract.firstVisitOn ? isoDay(contract.firstVisitOn) : null,
          ownerId: contract.ownerId,
          sites: siteIds.length,
          slas: slaIds.length,
          targets: targets?.length,
          assets: assets?.length,
        },
      },
      tx,
    );
    return { ok: true as const, id: contract.id };
  });
}

/** A renewal is a new contract that starts the day after the old one ends, on the same terms. */
export async function renewServiceContract(actorId: string, id: string, endDate: Date, value?: string | number | null): Promise<ServiceContractResult> {
  const amount = value === null || value === undefined || value === "" ? null : Number(value);
  if (amount !== null && (!Number.isFinite(amount) || amount < 0 || amount >= 1e12)) return refused("value", "Enter an amount such as 125000.00.");
  try {
    return await db.$transaction(async (tx) => {
      const old = await tx.serviceContract.findUnique({
        where: { id },
        include: {
          renewedBy: { select: { id: true } },
          sites: { select: { siteId: true, address: true, contact: true } },
          slas: { select: { slaId: true } },
          targets: { select: { priorityId: true, responseMinutes: true, onsiteMinutes: true, resolutionMinutes: true } },
          assets: { orderBy: { sortOrder: "asc" }, select: { siteId: true, system: true, item: true, quantity: true, serials: true, sortOrder: true } },
        },
      });
      if (!old) return refused("endDate", "This contract no longer exists.");
      if (old.renewedBy) return refused("endDate", "This contract has already been renewed.");
      if (old.canceledAt) return refused("endDate", "A cancelled contract cannot be renewed.");
      const startDate = new Date(old.endDate.getTime() + DAY_MS);
      if (endDate.getTime() < startDate.getTime()) return refused("endDate", `The renewal starts on ${isoDay(startDate)}. Choose an end date on or after that day.`);
      const renewed = await tx.serviceContract.create({
        data: {
          number: await nextNumber(tx),
          name: old.name,
          kind: old.kind,
          customerRef: old.customerRef,
          customerId: old.customerId,
          description: old.description,
          startDate,
          endDate,
          value: amount === null ? old.value : new Prisma.Decimal(amount.toFixed(2)),
          billing: old.billing,
          visitsPerYear: old.visitsPerYear,
          allSites: old.allSites,
          ownerId: old.ownerId,
          notifyDaysBefore: old.notifyDaysBefore,
          renewedFromId: old.id,
          createdById: actorId,
          sites: { create: old.sites },
          slas: { create: old.slas.map((s) => ({ slaId: s.slaId })) },
          // Phase 429: the same terms: the customer's contact, scope, service levels, visit cycles, staffing, billing and renewal.
          contractNo: old.contractNo,
          agreementUrl: old.agreementUrl,
          contactName: old.contactName,
          contactEmail: old.contactEmail,
          contactPhone: old.contactPhone,
          spareParts: old.spareParts,
          labourTravel: old.labourTravel,
          includedServices: old.includedServices,
          exclusions: old.exclusions,
          supportHours: old.supportHours,
          serviceTimeZone: old.serviceTimeZone,
          ticketIntake: old.ticketIntake,
          uptimeTarget: old.uptimeTarget,
          escalationNotes: old.escalationNotes,
          slaExceptions: old.slaExceptions,
          visitFrequency: old.visitFrequency,
          // The first visit is as far into the new term as it was into the old one.
          firstVisitOn: old.firstVisitOn ? new Date(Math.min(endDate.getTime(), startDate.getTime() + Math.max(0, old.firstVisitOn.getTime() - old.startDate.getTime()))) : null,
          visitTeam: old.visitTeam,
          visitPerSite: old.visitPerSite,
          visitChecklist: old.visitChecklist,
          engineersPerShift: old.engineersPerShift,
          shiftsPerDay: old.shiftsPerDay,
          roster: old.roster,
          gstRate: old.gstRate,
          invoiceTiming: old.invoiceTiming,
          paymentDays: old.paymentDays,
          billingNotes: old.billingNotes,
          renewalMethod: old.renewalMethod,
          renewalOwnerId: old.renewalOwnerId,
          noticeDays: old.noticeDays,
          renewalNotes: old.renewalNotes,
          assets: { create: old.assets },
        },
      });
      // Its own SLAs for the same targets: the old contract's go on serving the requests made under it.
      if (old.targets.length) await syncTargets(tx, renewed, old.targets);
      await planAgain(tx, renewed);
      await audit({ actorId, action: "renew", entityType: "ServiceContract", entityId: old.id, changes: { renewal: serviceContractRef(renewed.number) } }, tx);
      await audit({ actorId, action: "create", entityType: "ServiceContract", entityId: renewed.id, changes: { renewalOf: serviceContractRef(old.number), startDate: isoDay(startDate), endDate: isoDay(endDate) } }, tx);
      return { ok: true as const, id: renewed.id };
    });
  } catch (err) {
    // Two people renewing at once: the second finds it done.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return refused("endDate", "This contract has already been renewed.");
    throw err;
  }
}

/**
 * Phase 460: ties a contract to the earlier one it follows on from, where both were made on their
 * own (imported): the earlier one shows its renewal and is no longer announced as ending. Gives
 * the reason when they cannot be tied.
 */
export async function linkRenewal(tx: Prisma.TransactionClient, actorId: string, id: string, earlierId: string): Promise<string | null> {
  const rows = await tx.serviceContract.findMany({ where: { id: { in: [id, earlierId] } }, select: { id: true, number: true, customerId: true, startDate: true, renewedFromId: true, renewedBy: { select: { id: true, number: true } } } });
  const [now, old] = [rows.find((c) => c.id === id), rows.find((c) => c.id === earlierId)];
  if (!now || !old || now === old) return "The earlier contract no longer exists.";
  if (now.renewedFromId === old.id) return null;
  if (now.customerId !== old.customerId) return `${serviceContractRef(old.number)} is another customer's contract.`;
  if (now.startDate.getTime() <= old.startDate.getTime()) return `${serviceContractRef(old.number)} did not start before this contract.`;
  if (now.renewedFromId) return "This contract already follows on from another one.";
  if (old.renewedBy) return `${serviceContractRef(old.number)} has already been renewed, by ${serviceContractRef(old.renewedBy.number)}.`;
  await tx.serviceContract.update({ where: { id }, data: { renewedFromId: old.id } });
  await audit({ actorId, action: "renew", entityType: "ServiceContract", entityId: old.id, changes: { renewal: serviceContractRef(now.number) } }, tx);
  await audit({ actorId, action: "update", entityType: "ServiceContract", entityId: now.id, changes: { renewalOf: serviceContractRef(old.number) } }, tx);
  return null;
}

/**
 * Phase 460: takes the announcements that are due already as made, so that loading a year's
 * contracts sends no mail the next night: a contract inside its reminder period (it still shows as
 * Ending soon) and a visit within the week. What comes due later is announced as always.
 */
export async function holdReminders(tx: Prisma.TransactionClient, id: string, now = new Date()): Promise<void> {
  const c = await tx.serviceContract.findUnique({ where: { id }, select: { startDate: true, endDate: true, canceledAt: true, notifyDaysBefore: true, remindedForEnd: true } });
  if (!c) return;
  if (serviceContractState(c, now) === "EXPIRING" && c.remindedForEnd?.getTime() !== c.endDate.getTime()) await tx.serviceContract.update({ where: { id }, data: { remindedForEnd: c.endDate } });
  await tx.serviceVisit.updateMany({ where: { contractId: id, doneOn: null, remindedAt: null, plannedFor: { lte: new Date(now.getTime() + VISIT_DUE_DAYS * DAY_MS) } }, data: { remindedAt: now } });
}

/** Cancels a contract from now: requests made after this no longer fall under it. */
export async function cancelServiceContract(actorId: string, id: string, reason: string | null | undefined): Promise<{ ok: true }> {
  const cancelReason = reason?.trim().slice(0, 500) || null;
  const done = await db.serviceContract.updateMany({ where: { id, canceledAt: null }, data: { canceledAt: new Date(), cancelReason } });
  if (done.count) await audit({ actorId, action: "cancel", entityType: "ServiceContract", entityId: id, changes: { reason: cancelReason } });
  return { ok: true };
}

/** Takes a cancellation back. */
export async function reinstateServiceContract(actorId: string, id: string): Promise<{ ok: true }> {
  const done = await db.serviceContract.updateMany({ where: { id, canceledAt: { not: null } }, data: { canceledAt: null, cancelReason: null } });
  if (done.count) await audit({ actorId, action: "reinstate", entityType: "ServiceContract", entityId: id });
  return { ok: true };
}

/** Deletes a contract nothing hangs on. One with requests or visits done is cancelled instead. */
export async function deleteServiceContract(actorId: string, id: string): Promise<{ ok: true } | { error: string }> {
  const [requests, visits] = await Promise.all([db.request.count({ where: { serviceContractId: id } }), db.serviceVisit.count({ where: { contractId: id, doneOn: { not: null } } })]);
  if (requests || visits) {
    return { error: `This contract has ${requests} ${requests === 1 ? "request" : "requests"} and ${visits} ${visits === 1 ? "visit" : "visits"} done under it. Cancel it instead.` };
  }
  const gone = await db.serviceContract.deleteMany({ where: { id } });
  if (gone.count) await audit({ actorId, action: "delete", entityType: "ServiceContract", entityId: id });
  return { ok: true };
}

export type VisitResult = { ok: true } | { error: string; fieldErrors?: Record<string, string[]> };
const visitRefused = (field: string, message: string): VisitResult => ({ error: "Check the highlighted fields.", fieldErrors: { [field]: [message] } });

/** A site a visit under the contract can be at: one of the customer's, and one the contract covers. */
async function visitSiteOk(tx: Tx, c: { id: string; customerId: string; allSites: boolean }, siteId: string): Promise<boolean> {
  if (c.allSites) return Boolean(await tx.site.findFirst({ where: { id: siteId, customerId: c.customerId }, select: { id: true } }));
  return Boolean(await tx.serviceContractSite.findFirst({ where: { contractId: c.id, siteId }, select: { siteId: true } }));
}

/** Plans one more visit (visitId null) or moves a visit that is not done yet. */
export async function saveVisit(actorId: string, contractId: string, visitId: string | null, input: { plannedFor: Date; siteId?: string | null }): Promise<VisitResult> {
  return db.$transaction(async (tx) => {
    const c = await tx.serviceContract.findUnique({ where: { id: contractId }, select: { id: true, customerId: true, allSites: true, startDate: true, endDate: true } });
    if (!c) return { error: "This contract no longer exists." };
    if (input.plannedFor.getTime() < c.startDate.getTime() || input.plannedFor.getTime() > c.endDate.getTime()) {
      return visitRefused("plannedFor", `Choose a day inside the term, ${isoDay(c.startDate)} to ${isoDay(c.endDate)}.`);
    }
    const siteId = input.siteId || null;
    if (siteId && !(await visitSiteOk(tx, c, siteId))) return visitRefused("siteId", "Choose a site this contract covers.");
    if (visitId) {
      // A new day re-arms the reminder.
      const moved = await tx.serviceVisit.updateMany({ where: { id: visitId, contractId, doneOn: null }, data: { plannedFor: input.plannedFor, siteId, remindedAt: null } });
      if (!moved.count) return { error: "This visit is already done, or no longer exists." };
    } else {
      visitId = (await tx.serviceVisit.create({ data: { contractId, plannedFor: input.plannedFor, siteId } })).id;
    }
    await audit({ actorId, action: "visit.planned", entityType: "ServiceContract", entityId: contractId, changes: { visit: visitId, plannedFor: isoDay(input.plannedFor) } }, tx);
    return { ok: true as const };
  });
}

/** Marks a visit done on a day, with what was found and, when there is one, the request it was done under. */
export async function markVisitDone(actorId: string, visitId: string, input: { doneOn: Date; note?: string | null; requestNumber?: number | null }): Promise<VisitResult> {
  if (input.doneOn.getTime() > Date.now() + DAY_MS) return visitRefused("doneOn", "A visit cannot be done on a day still to come.");
  try {
    return await db.$transaction(async (tx) => {
      const v = await tx.serviceVisit.findUnique({ where: { id: visitId }, select: { id: true, contractId: true, contract: { select: { customerId: true } } } });
      if (!v) return { error: "This visit no longer exists." };
      let requestId: string | null = null;
      if (input.requestNumber) {
        const r = await tx.request.findFirst({ where: { number: input.requestNumber, isDeleted: false, OR: [{ serviceContractId: v.contractId }, { customerId: v.contract.customerId }] }, select: { id: true } });
        if (!r) return visitRefused("requestNumber", "No request of this customer has that number.");
        requestId = r.id;
      }
      await tx.serviceVisit.update({ where: { id: visitId }, data: { doneOn: input.doneOn, doneById: actorId, note: input.note?.trim().slice(0, 4000) || null, requestId } });
      await audit({ actorId, action: "visit.done", entityType: "ServiceContract", entityId: v.contractId, changes: { visit: visitId, doneOn: isoDay(input.doneOn) } }, tx);
      return { ok: true as const };
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return visitRefused("requestNumber", "Another visit already names this request.");
    throw err;
  }
}

/** Takes "done" back: the visit is to do again on its planned day. */
export async function reopenVisit(actorId: string, visitId: string): Promise<VisitResult> {
  const v = await db.serviceVisit.findUnique({ where: { id: visitId }, select: { contractId: true, doneOn: true } });
  if (!v?.doneOn) return { ok: true };
  await db.serviceVisit.update({ where: { id: visitId }, data: { doneOn: null, doneById: null, requestId: null } });
  await audit({ actorId, action: "visit.reopened", entityType: "ServiceContract", entityId: v.contractId, changes: { visit: visitId } });
  return { ok: true };
}

/** Takes a visit off the plan. A visit that was done stays: it is a record of work. */
export async function removeVisit(actorId: string, visitId: string): Promise<VisitResult> {
  const v = await db.serviceVisit.findUnique({ where: { id: visitId }, select: { contractId: true, doneOn: true, plannedFor: true } });
  if (!v) return { ok: true };
  if (v.doneOn) return { error: "A visit that was done stays on the contract." };
  await db.serviceVisit.deleteMany({ where: { id: visitId, doneOn: null } });
  await audit({ actorId, action: "visit.removed", entityType: "ServiceContract", entityId: v.contractId, changes: { visit: visitId, plannedFor: isoDay(v.plannedFor) } });
  return { ok: true };
}

/** The mail addresses of the technicians among these people who are still at work. */
async function technicianMails(ids: (string | null | undefined)[]): Promise<string[]> {
  const wanted = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (!wanted.length) return [];
  return (await db.user.findMany({ where: { id: { in: wanted }, isActive: true, userType: "TECHNICIAN" }, select: { email: true } })).map((u) => u.email);
}

/**
 * The daily reminders, to the contract's owner and the customer's account manager (technicians
 * only: nothing here writes to a customer). A contract entering its reminder period is announced
 * once per end date; a visit is announced once, a week before its day.
 */
export async function sendServiceContractReminders(now = new Date()) {
  let reminders = 0;
  const ending = await db.serviceContract.findMany({
    where: { canceledAt: null, renewedBy: null, endDate: { gte: new Date(now.getTime() - DAY_MS) } },
    include: { customer: { select: { name: true, accountManagerId: true } } },
  });
  // Phase 513: an automation that tells of contracts ending takes this over for the kinds it speaks for.
  const automated = await contractKindsAutomated();
  for (const c of ending) {
    if (automated.has(c.kind)) continue;
    if (serviceContractState(c, now) !== "EXPIRING") continue;
    if (c.remindedForEnd && c.remindedForEnd.getTime() === c.endDate.getTime()) continue;
    // Claimed first, so two workers do not both send.
    const claim = await db.serviceContract.updateMany({ where: { id: c.id, OR: [{ remindedForEnd: null }, { remindedForEnd: { not: c.endDate } }] }, data: { remindedForEnd: c.endDate } });
    if (claim.count !== 1) continue;
    const days = Math.max(0, Math.ceil((c.endDate.getTime() - now.getTime()) / DAY_MS));
    const told = await notifyEvent(
      db,
      "serviceContract.ending",
      { "contract.ref": serviceContractRef(c.number), "contract.name": c.name, "contract.customer": c.customer.name, "contract.days": `${days} day${days === 1 ? "" : "s"}`, "contract.endDate": dayText(c.endDate) },
      // Phase 429: and the person named for the renewal.
      await technicianMails([c.ownerId, c.customer.accountManagerId, c.renewalOwnerId]),
      { entityType: "ServiceContract", entityId: c.id, link: { label: "Open the contract", url: `${appUrl()}/service-contracts/${c.id}` } },
    );
    if (told) reminders++;
  }

  let visits = 0;
  const due = (await visitsAutomated()) ? [] : await db.serviceVisit.findMany({
    where: { doneOn: null, remindedAt: null, plannedFor: { gte: new Date(now.getTime() - DAY_MS), lte: new Date(now.getTime() + VISIT_DUE_DAYS * DAY_MS) }, contract: { canceledAt: null } },
    include: { site: { select: { name: true } }, contract: { select: { id: true, number: true, name: true, ownerId: true, customer: { select: { name: true, accountManagerId: true } } } } },
  });
  for (const v of due) {
    const claim = await db.serviceVisit.updateMany({ where: { id: v.id, remindedAt: null, doneOn: null }, data: { remindedAt: now } });
    if (claim.count !== 1) continue;
    const told = await notifyEvent(
      db,
      "serviceContract.visit.due",
      {
        "contract.ref": serviceContractRef(v.contract.number),
        "contract.name": v.contract.name,
        "contract.customer": v.contract.customer.name,
        "visit.date": dayText(v.plannedFor),
        "visit.site": v.site ? ` at ${v.site.name}` : "",
      },
      await technicianMails([v.contract.ownerId, v.contract.customer.accountManagerId]),
      { entityType: "ServiceContract", entityId: v.contract.id, link: { label: "Open the contract", url: `${appUrl()}/service-contracts/${v.contract.id}` } },
    );
    if (told) visits++;
  }
  return { reminders, visits };
}