// Phase 501: the service contracts of a customer in the self-service portal, for the people who may
// read all of their company's requests (Phase 500), while the Contracts tab is ticked in Setup >
// Portal settings. It is commercial information, so unlike the other tabs the tick is asked here
// too: unticked, the pages do not open by their address either.
//
// What a customer reads is listed field by field below and nothing else is read from the database:
// never the value, tax, billing or renewal, the description (the desk's own remarks), escalation
// notes, SLA exceptions, the owner, staffing, serial numbers, contact details, the agreement's link,
// or a visit's note, engineer and request. Contracts that ended or were cancelled are left out: an
// ended one may have been renewed without the desk having the new one yet.
import type { Prisma } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { colleagueRequests } from "@/lib/portal";
import { DAY_MS, KIND_SHORT, LABOUR_COVER, minutesText, SERVICE_CONTRACT_KINDS, serviceContractRef, SPARES_COVER, SUPPORT_HOURS, TICKET_INTAKE } from "@/lib/service-contracts/terms";
import { getSetting } from "@/lib/settings";

type Viewer = Pick<CurrentUser, "id" | "userType">;

/** The portal's contracts are for customers; a technician's are in the console. */
export const seesPortalContracts = (user: Pick<CurrentUser, "userType">) => user.userType === "REQUESTER";

/**
 * The customer whose contracts this person may read, or null. One rule decides it, the one for the
 * company's requests: whoever is ticked on the customer's page reads both.
 */
export async function contractsCustomer(user: Viewer): Promise<string | null> {
  if (!seesPortalContracts(user)) return null;
  const { navTabs } = await getSetting("portal");
  if (!navTabs.includes("contracts")) return null;
  const company = await colleagueRequests(user.id);
  return company?.scope === "customer" ? (company.area.customerId ?? null) : null;
}

/** The contracts of a customer that run now or start later (a term's last day counts whole). */
export const customerContractsWhere = (customerId: string, now: Date): Prisma.ServiceContractWhereInput => ({
  customerId,
  canceledAt: null,
  endDate: { gt: new Date(now.getTime() - DAY_MS) },
});

/** Does the portal show this person the Contracts tab? Only with a contract to read. */
export async function showsContractsTab(user: Viewer, now = new Date()): Promise<boolean> {
  const customerId = await contractsCustomer(user);
  if (!customerId) return false;
  return Boolean(await db.serviceContract.findFirst({ where: customerContractsWhere(customerId, now), select: { id: true } }));
}

/** Active, or not started yet. The desk's own "Ending soon" follows its reminder and is not said here. */
export const contractStatus = (startDate: Date, now: Date) =>
  now.getTime() < startDate.getTime() ? { label: "Starts later", color: "#2563eb" } : { label: "Active", color: "#16a34a" };

type VisitRow = { id: string; plannedFor: Date; doneOn: Date | null; site: { name: string } | null };
export type PortalVisit = { id: string; site: string | null; day: Date | null };

/**
 * The visits as a customer reads them: what is coming, soonest first, and what was done, latest
 * first. One whose day has passed without being marked done has no date to promise: it comes last,
 * with none ("Date to be confirmed"). Pure.
 */
export function customerVisits(visits: VisitRow[], now: Date): { coming: PortalVisit[]; done: PortalVisit[] } {
  const row = (v: VisitRow, day: Date | null): PortalVisit => ({ id: v.id, site: v.site?.name ?? null, day });
  const open = visits.filter((v) => !v.doneOn).sort((a, b) => a.plannedFor.getTime() - b.plannedFor.getTime());
  const passed = (v: VisitRow) => now.getTime() >= v.plannedFor.getTime() + DAY_MS;
  return {
    coming: [...open.filter((v) => !passed(v)).map((v) => row(v, v.plannedFor)), ...open.filter(passed).map((v) => row(v, null))],
    done: visits
      .filter((v) => v.doneOn)
      .sort((a, b) => b.doneOn!.getTime() - a.doneOn!.getTime())
      .map((v) => row(v, v.doneOn)),
  };
}

const HEAD_SELECT = {
  number: true,
  name: true,
  kind: true,
  contractNo: true,
  startDate: true,
  endDate: true,
} satisfies Prisma.ServiceContractSelect;
const VISIT_SELECT = { id: true, plannedFor: true, doneOn: true, site: { select: { name: true } } } satisfies Prisma.ServiceVisitSelect;

/** The company's contracts, the ones running first and by their last day, each with its next visit. */
export async function companyContracts(customerId: string, { skip, take, now = new Date() }: { skip: number; take: number; now?: Date }) {
  const where = customerContractsWhere(customerId, now);
  const [total, rows] = await Promise.all([
    db.serviceContract.count({ where }),
    db.serviceContract.findMany({
      where,
      orderBy: [{ endDate: "asc" }, { number: "asc" }],
      skip,
      take,
      select: {
        ...HEAD_SELECT,
        visits: { where: { doneOn: null, plannedFor: { gt: new Date(now.getTime() - DAY_MS) } }, orderBy: { plannedFor: "asc" }, take: 1, select: { plannedFor: true, site: { select: { name: true } } } },
      },
    }),
  ]);
  return {
    total,
    rows: rows.map(({ visits, kind, ...c }) => ({
      ...c,
      reference: serviceContractRef(c.number),
      kind: KIND_SHORT[kind],
      status: contractStatus(c.startDate, now),
      nextVisit: visits[0] ? { day: visits[0].plannedFor, site: visits[0].site?.name ?? null } : null,
    })),
  };
}

const label = <T extends string>(of: Record<T, string>, value: string | null): string | null => (value && value in of ? of[value as T] : null);

/** One contract of the company, found by its number and the company together: another's reads as none. */
export async function companyContract(customerId: string, number: number, now = new Date()) {
  const c = await db.serviceContract.findFirst({
    where: { AND: [customerContractsWhere(customerId, now), { number }] },
    select: {
      ...HEAD_SELECT,
      customerRef: true,
      allSites: true,
      sites: { select: { site: { select: { name: true } } } },
      spareParts: true,
      labourTravel: true,
      includedServices: true,
      exclusions: true,
      supportHours: true,
      ticketIntake: true,
      uptimeTarget: true,
      targets: { select: { responseMinutes: true, onsiteMinutes: true, resolutionMinutes: true, priority: { select: { name: true, sortOrder: true } } } },
      assets: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, system: true, item: true, quantity: true, site: { select: { name: true } } } },
      visits: { select: VISIT_SELECT },
    },
  });
  if (!c) return null;
  return {
    number: c.number,
    reference: serviceContractRef(c.number),
    name: c.name,
    kind: SERVICE_CONTRACT_KINDS[c.kind],
    contractNo: c.contractNo,
    customerRef: c.customerRef,
    startDate: c.startDate,
    endDate: c.endDate,
    status: contractStatus(c.startDate, now),
    allSites: c.allSites,
    sites: c.allSites ? [] : c.sites.map((s) => s.site.name).sort((a, b) => a.localeCompare(b)),
    cover: {
      spareParts: label(SPARES_COVER, c.spareParts),
      labourTravel: label(LABOUR_COVER, c.labourTravel),
      supportHours: label(SUPPORT_HOURS, c.supportHours),
      ticketIntake: label(TICKET_INTAKE, c.ticketIntake),
      uptime: c.uptimeTarget === null ? null : `${Number(c.uptimeTarget)}%`,
      included: c.includedServices?.trim() || null,
      exclusions: c.exclusions?.trim() || null,
    },
    targets: c.targets
      .sort((a, b) => a.priority.sortOrder - b.priority.sortOrder)
      .map((t) => ({ priority: t.priority.name, response: minutesText(t.responseMinutes), onsite: t.onsiteMinutes ? minutesText(t.onsiteMinutes) : null, resolution: minutesText(t.resolutionMinutes) })),
    items: c.assets.map((a) => ({ id: a.id, system: a.system, item: a.item, quantity: a.quantity, site: a.site?.name ?? null })),
    visits: customerVisits(c.visits, now),
  };
}
