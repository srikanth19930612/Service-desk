// Phase 213: the ids of the requests a list shows, in a sort worked out per request (sort.ts).
// Server only.
import type { Prisma } from "@/generated/prisma/client";
import { isRankedSort, RANK_ID, RANKED_SORTS } from "@/lib/changes/sort";
import { db } from "@/lib/db";
import type { SortDir, SortValue } from "@/lib/list-table";
import { sortedByField, type ListFieldDef } from "@/lib/list-fields";
import type { ListParams, SearchIds } from "./queries";
import { pickListRanks } from "@/lib/pick-list-ranks";
import { isRequestLookedUpSort, REQUEST_SORT_CANDIDATES, sortedRequestIds, type RequestComputedSort, type RequestLookedUpSort, type RequestSortContext, type RequestSortRow } from "./sort";

/** Phase 216: the request's active additional fields, in Setup's order (they are columns and sorts of the list). */
export async function requestFieldDefs(): Promise<ListFieldDef[]> {
  return db.customField.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }], select: { key: true, label: true, type: true, options: true } });
}

/** Phase 216: the newest `limit` requests `where` picks, in an additional field's order (empty last). */
export async function requestFieldSortIds(where: Prisma.RequestWhereInput, def: ListFieldDef, dir: SortDir, limit = REQUEST_SORT_CANDIDATES): Promise<string[]> {
  const rows = await db.request.findMany({ where, orderBy: { number: "desc" }, take: limit, select: { id: true, number: true, customFields: true } });
  return sortedByField(def, dir, rows);
}

/**
 * Phase 228: each request's value for a sort kept in another table. Who last updated it is the last
 * person in its history (automation and the system are not people); the maintenance is the schedule
 * of the latest run that raised it; the project is the lowest number of the projects it is linked
 * to; the total cost is its worklogs' cost and other charges, none without worklogs.
 */
export async function lookedUpValues(key: RequestLookedUpSort, ids: string[]): Promise<Map<string, SortValue>> {
  if (!ids.length) return new Map();
  switch (key) {
    case "lastUpdatedBy": {
      const last = await db.auditLog.findMany({
        where: { entityType: "Request", entityId: { in: ids }, actorType: "user", actorId: { not: null } },
        orderBy: { createdAt: "desc" },
        distinct: ["entityId"],
        select: { entityId: true, actor: { select: { name: true } } },
      });
      return new Map(last.flatMap((a) => (a.entityId && a.actor ? [[a.entityId, a.actor.name.trim() || null] as const] : [])));
    }
    case "maintenance": {
      const runs = await db.maintenanceRun.findMany({
        where: { recordType: "REQUEST", recordId: { in: ids }, ok: true },
        orderBy: { ranAt: "desc" },
        distinct: ["recordId"],
        select: { recordId: true, schedule: { select: { name: true } } },
      });
      return new Map(runs.flatMap((r) => (r.recordId ? [[r.recordId, r.schedule.name.trim() || null] as const] : [])));
    }
    case "project": {
      const links = await db.projectRequest.findMany({ where: { requestId: { in: ids } }, select: { requestId: true, project: { select: { number: true } } } });
      const out = new Map<string, SortValue>();
      for (const l of links) {
        const was = out.get(l.requestId);
        if (typeof was !== "number" || l.project.number < was) out.set(l.requestId, l.project.number);
      }
      return out;
    }
    case "totalCost": {
      const sums = await db.worklog.groupBy({ by: ["requestId"], where: { requestId: { in: ids } }, _sum: { cost: true, otherCharges: true } });
      return new Map(sums.map((s) => [s.requestId, Math.round((Number(s._sum.cost ?? 0) + Number(s._sum.otherCharges ?? 0)) * 100) / 100] as const));
    }
  }
}

/**
 * Phase 234: the requests a looked-up column search box matches. Last updated by: those whose last
 * person in the history (as the column shows it) has a name containing the text; Maintenance: those
 * raised by a schedule whose name contains it. Each looks through the newest REQUEST_SORT_CANDIDATES
 * matches at most, as the sorts do. Nothing is read for a box left empty.
 */
export async function columnSearchIds(cs: ListParams["cs"]): Promise<SearchIds> {
  const has = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const out: SearchIds = {};
  if (cs.maintenance) {
    const runs = await db.maintenanceRun.findMany({
      where: { recordType: "REQUEST", ok: true, recordId: { not: null }, schedule: { name: has(cs.maintenance) } },
      orderBy: { ranAt: "desc" },
      distinct: ["recordId"],
      take: REQUEST_SORT_CANDIDATES,
      select: { recordId: true },
    });
    out.maintenance = runs.flatMap((r) => (r.recordId ? [r.recordId] : []));
  }
  if (cs.lastUpdatedBy) {
    // Requests the person touched at all, then those where they were the last.
    const touched = await db.auditLog.findMany({
      where: { entityType: "Request", entityId: { not: null }, actorType: "user", actor: { name: has(cs.lastUpdatedBy) } },
      orderBy: { createdAt: "desc" },
      distinct: ["entityId"],
      take: REQUEST_SORT_CANDIDATES,
      select: { entityId: true },
    });
    const ids = touched.flatMap((t) => (t.entityId ? [t.entityId] : []));
    const last = await lookedUpValues("lastUpdatedBy", ids);
    const needle = cs.lastUpdatedBy.toLowerCase();
    out.lastUpdatedBy = ids.filter((id) => String(last.get(id) ?? "").toLowerCase().includes(needle));
  }
  return out;
}

/** The newest `limit` requests `where` picks, in the sort, reading only what it needs. */
export async function requestSortIds(where: Prisma.RequestWhereInput, key: RequestComputedSort, dir: SortDir, limit = REQUEST_SORT_CANDIDATES): Promise<string[]> {
  const select: Prisma.RequestSelect = { id: true, number: true };
  if (isRequestLookedUpSort(key)) {
    const found = await db.request.findMany({ where, orderBy: { number: "desc" }, take: limit, select: { id: true, number: true } });
    const values = await lookedUpValues(key, found.map((r) => r.id));
    return sortedRequestIds(key, dir, found.map((r) => ({ ...r, looked: values.get(r.id) ?? null })));
  }
  if (key === "serviceCategory") select.template = { select: { name: true, serviceCategory: { select: { name: true } } } };
  else if (isRankedSort(key)) select[RANK_ID[key] as "priorityId" | "impactId" | "urgencyId"] = true;
  // A named sort reads the related record's name (a cast: the relation's union is too wide to name).
  else (select as Record<string, unknown>)[key] = { select: { name: true } };
  const rows = (await db.request.findMany({ where, orderBy: { number: "desc" }, take: limit, select })) as unknown as RequestSortRow[];
  const ctx: RequestSortContext = isRankedSort(key) ? { ranks: await pickListRanks(RANKED_SORTS[key]) } : {};
  return sortedRequestIds(key, dir, rows, ctx);
}
