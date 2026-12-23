// Phase 233: the requests an export takes (export-scope.ts says which), as a list query and a
// filter: all data is the view "all"; the selected requests stay within the current view and the
// person's scope. Server only (the list's queries).
import type { Prisma } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/user-context";
import { exportRequestOf } from "./export-scope";
import { buildListWhere, maintenanceRequestIds, parseListParams, updatedByMeIds } from "./queries";
import { requestRefPrefixes } from "./ref-prefixes";
import { columnSearchIds, requestFieldDefs } from "./sort-ids";
import { effectiveTimeFilter } from "./time-filter";
import { requestTimeFilterFor } from "./time-filter-store";
import { firstWeekday } from "@/lib/instance";

/** What the export reads, or null when the person may not see that list. */
export async function requestExportWhere(user: CurrentUser, sp: URLSearchParams) {
  const asked = exportRequestOf(sp);
  const params = parseListParams(asked.query);
  // Phase 222: the additional field searches of the column search row export with the list.
  const fieldDefs = await requestFieldDefs();
  const extra = {
    fieldDefs,
    // Phase 234: the column searches matched in other tables.
    searchIds: await columnSearchIds(params.cs),
    ...(params.view === "updated_by_me" ? { updatedIds: await updatedByMeIds(user.id) } : params.view === "from_maintenance" ? { maintenanceIds: await maintenanceRequestIds() } : {}),
    // Phase 405: the search box's references, read as the list reads them.
    ...(params.q ? { refPrefixes: await requestRefPrefixes() } : {}),
  };
  // Phase 238: the current view (and its ticked rows) follows the list's Time Filter, the person's
  // choice unless the address names a range; all data takes every request, whatever the view.
  const time = effectiveTimeFilter(params, params.range || asked.scope === "all" ? "all" : await requestTimeFilterFor(user.id));
  const viewWhere = buildListWhere(user, { ...params, ...time }, new Date(), { ...extra, firstWeekday: await firstWeekday() });
  if (!viewWhere) return null;
  const where: Prisma.RequestWhereInput = asked.scope === "selected" ? { AND: [viewWhere, { id: { in: asked.ids } }] } : viewWhere;
  return { scope: asked.scope, params, where, fieldDefs };
}
