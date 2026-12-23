// Phase 423: service contracts held with customers (AMC, CMC, O&M). The only code that creates or
// changes them, plans their visits, and decides which contract a request falls under. Server
// only; the rules about dates are in ./terms (pure). They are governed by the "contracts" right,
// as vendor contracts are: no new right, so a desk that is already running needs no new role.
import { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { scopeFor } from "@/lib/permissions";
import type { ScopedUser } from "@/lib/requests/scope";
import { DAY_MS, VISIT_DUE_DAYS, inForce, inForceWindow, isoDay, planVisits, serviceContractRef, serviceContractState, type ServiceBilling, type ServiceContractKind } from "./terms";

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
async function planAgain(tx: Tx, c: { id: string; startDate: Date; endDate: Date; visitsPerYear: number }) {
  const done = await tx.serviceVisit.count({ where: { contractId: c.id, doneOn: { not: null } } });
  await tx.serviceVisit.deleteMany({ where: { contractId: c.id, doneOn: null } });
  const days = planVisits(c.startDate, c.endDate, c.visitsPerYear).slice(done);
  if (!days.length) return;
  const sites = await tx.serviceContractSite.findMany({ where: { contractId: c.id }, select: { siteId: true }, take: 2 });
  const siteId = sites.length === 1 ? sites[0].siteId : null;
  await tx.serviceVisit.createMany({ data: days.map((plannedFor) => ({ contractId: c.id, plannedFor, siteId })) });
}

/** Creates a contract (id null) or changes one. Changing its term or its visits a year plans the visits not yet done again. */
export async function saveServiceContract(actorId: string, id: string | null, input: ServiceContractInput): Promise<ServiceContractResult> {
  if (input.endDate.getTime() < input.startDate.getTime()) return refused("endDate", "The end date is before the start date.");
  const amount = input.value === null || input.value === undefined || input.value === "" ? null : Number(input.value);
  if (amount !== null && (!Number.isFinite(amount) || amount < 0 || amount >= 1e12)) return refused("value", "Enter an amount such as 125000.00.");
  const siteIds = input.allSites ? [] : [...new Set(input.siteIds)];
  if (!input.allSites && !siteIds.length) return refused("siteIds", "Tick the sites it covers, or choose every site.");
  const slaIds = [...new Set(input.slaIds)];

  return db.$transaction(async (tx) => {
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
      ? await tx.serviceContract.update({ where: { id: current.id }, data: { ...data, ownerId } })
      : // Nobody chosen: the customer's account manager looks after it, else whoever made it.
        await tx.serviceContract.create({ data: { ...data, number: await nextNumber(tx), createdById: actorId, ownerId: ownerId ?? customer.accountManagerId ?? actorId } });

    await tx.serviceContractSite.deleteMany({ where: { contractId: contract.id, siteId: { notIn: siteIds } } });
    if (siteIds.length) await tx.serviceContractSite.createMany({ data: siteIds.map((siteId) => ({ contractId: contract.id, siteId })), skipDuplicates: true });
    await tx.serviceContractSla.deleteMany({ where: { contractId: contract.id, slaId: { notIn: slaIds } } });
    if (slaIds.length) await tx.serviceContractSla.createMany({ data: slaIds.map((slaId) => ({ contractId: contract.id, slaId })), skipDuplicates: true });

    const termChanged = !current || current.visitsPerYear !== data.visitsPerYear || current.startDate.getTime() !== data.startDate.getTime() || current.endDate.getTime() !== data.endDate.getTime();
    if (termChanged) await planAgain(tx, contract);
    await audit(
      {
        actorId,
        action: current ? "update" : "create",
        entityType: "ServiceContract",
        entityId: contract.id,
        changes: { ...data, value: amount, startDate: isoDay(data.startDate), endDate: isoDay(data.endDate), ownerId: contract.ownerId, sites: siteIds.length, slas: slaIds.length },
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
      const old = await tx.serviceContract.findUnique({ where: { id }, include: { renewedBy: { select: { id: true } }, sites: { select: { siteId: true } }, slas: { select: { slaId: true } } } });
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
          sites: { create: old.sites.map((s) => ({ siteId: s.siteId })) },
          slas: { create: old.slas.map((s) => ({ slaId: s.slaId })) },
        },
      });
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
  for (const c of ending) {
    if (serviceContractState(c, now) !== "EXPIRING") continue;
    if (c.remindedForEnd && c.remindedForEnd.getTime() === c.endDate.getTime()) continue;
    // Claimed first, so two workers do not both send.
    const claim = await db.serviceContract.updateMany({ where: { id: c.id, OR: [{ remindedForEnd: null }, { remindedForEnd: { not: c.endDate } }] }, data: { remindedForEnd: c.endDate } });
    if (claim.count !== 1) continue;
    const days = Math.max(0, Math.ceil((c.endDate.getTime() - now.getTime()) / DAY_MS));
    const told = await notifyEvent(
      db,
      "serviceContract.ending",
      { "contract.ref": serviceContractRef(c.number), "contract.name": c.name, "contract.customer": c.customer.name, "contract.days": `${days} day${days === 1 ? "" : "s"}`, "contract.endDate": isoDay(c.endDate) },
      await technicianMails([c.ownerId, c.customer.accountManagerId]),
      { entityType: "ServiceContract", entityId: c.id, link: { label: "Open the contract", url: `${appUrl()}/service-contracts/${c.id}` } },
    );
    if (told) reminders++;
  }

  let visits = 0;
  const due = await db.serviceVisit.findMany({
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
        "visit.date": isoDay(v.plannedFor),
        "visit.site": v.site ? ` at ${v.site.name}` : "",
      },
      await technicianMails([v.contract.ownerId, v.contract.customer.accountManagerId]),
      { entityType: "ServiceContract", entityId: v.contract.id, link: { label: "Open the contract", url: `${appUrl()}/service-contracts/${v.contract.id}` } },
    );
    if (told) visits++;
  }
  return { reminders, visits };
}