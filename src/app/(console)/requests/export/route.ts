import { getCurrentUser } from "@/lib/auth/session";
import { csvCell } from "@/lib/csv-out";
import { db } from "@/lib/db";
import { formatCustomValue, parseValues } from "@/lib/requests/custom-fields";
import { inIdOrder } from "@/lib/list-table";
import { buildListWhere, isOverdueNow, LIST_INCLUDE, maintenanceRequestIds, parseListParams, requestOrderBy, updatedByMeIds } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import { isRequestComputedSort } from "@/lib/requests/sort";
import { requestFieldDefs, requestFieldSortIds, requestSortIds } from "@/lib/requests/sort-ids";
import { fieldOf } from "@/lib/list-fields";
import { getSetting } from "@/lib/settings";

const MAX_ROWS = 10_000;


export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  // The console's export, with its technician, group and SLA columns: technicians only, as the
  // request list is (Phase 161, SEC-09). Requesters see their requests in the portal.
  if (user.userType !== "TECHNICIAN") return new Response("Forbidden", { status: 403 });
  const params = parseListParams(Object.fromEntries(new URL(request.url).searchParams));
  // Phase 222: the additional field searches of the column search row export with the list.
  const fieldDefs = await requestFieldDefs();
  const extra = {
    fieldDefs,
    ...(params.view === "updated_by_me" ? { updatedIds: await updatedByMeIds(user.id) } : params.view === "from_maintenance" ? { maintenanceIds: await maintenanceRequestIds() } : {}),
  };
  const where = buildListWhere(user, params, new Date(), extra);
  if (!where) return new Response("Forbidden", { status: 403 });

  const include = { ...LIST_INCLUDE, category: { select: { name: true } }, site: { select: { name: true } } };
  // Phase 213: a sort worked out per request exports in that order, over the same newest rows.
  const computed = params.sort && isRequestComputedSort(params.sort) ? params.sort : null;
  // Phase 216: and a sort by an active additional field.
  const field = params.sort ? fieldOf(fieldDefs, params.sort) : undefined;
  const ids = field ? await requestFieldSortIds(where, field, params.dir, MAX_ROWS) : computed ? await requestSortIds(where, computed, params.dir, MAX_ROWS) : null;
  const [settings, customDefs, rows] = await Promise.all([
    getSetting("requests"),
    db.customField.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
    ids
      ? db.request.findMany({ where: { id: { in: ids } }, include }).then((found) => inIdOrder(ids, found))
      : db.request.findMany({ where, include, orderBy: requestOrderBy(params), take: MAX_ROWS }),
  ]);
  const now = new Date();
  const header = ["ID", "Subject", "Kind", "Requester", "Requester email", "Technician", "Group", "Site", "Category", "Status", "Priority", "Created", "Due by", "Overdue", "First response", "Resolved", "Closed", ...customDefs.map((d) => d.label)];
  const lines = [header.map(csvCell).join(",")];
  for (const r of rows) {
    lines.push(
      [
        formatRef(r, settings),
        r.subject,
        r.kind === "INCIDENT" ? "Incident" : "Service request",
        r.requester.name,
        r.requester.email,
        r.technician?.name,
        r.group?.name,
        r.site?.name,
        r.category?.name,
        r.status.name,
        r.priority?.name,
        r.createdAt,
        r.resolutionDueAt,
        isOverdueNow(r, now) ? "Yes" : "No",
        r.firstRespondedAt,
        r.resolvedAt,
        r.closedAt,
        ...customDefs.map((d) => formatCustomValue(d, parseValues(r.customFields)[d.key])),
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return new Response("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="requests-${now.toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
