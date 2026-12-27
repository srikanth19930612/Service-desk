import { getCurrentUser } from "@/lib/auth/session";
import { csvCell, csvMoment } from "@/lib/csv-out";
import { db } from "@/lib/db";
import { formatCustomValue, parseValues } from "@/lib/requests/custom-fields";
import { inIdOrder } from "@/lib/list-table";
import { isOverdueNow, LIST_INCLUDE, requestOrderBy } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import { requestExportWhere } from "@/lib/requests/export-where";
import { isRequestComputedSort } from "@/lib/requests/sort";
import { requestFieldSortIds, requestSortIds } from "@/lib/requests/sort-ids";
import { fieldOf } from "@/lib/list-fields";
import { getSetting } from "@/lib/settings";
import { todayIso, viewerTimeZone } from "@/lib/time";
import { listOf, logPii } from "@/lib/privacy/pii-log";

const MAX_ROWS = 10_000;


export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  // The console's export, with its technician, group and SLA columns: technicians only, as the
  // request list is (Phase 161, SEC-09). Requesters see their requests in the portal.
  if (user.userType !== "TECHNICIAN") return new Response("Forbidden", { status: 403 });
  // Phase 233: the reference's choice of data: every request (the view "all"), the current view, or
  // the requests ticked in it (still within the view and the person's scope).
  const read = await requestExportWhere(user, new URL(request.url).searchParams);
  if (!read) return new Response("Forbidden", { status: 403 });
  const { params, where, fieldDefs } = read;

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
  const zone = viewerTimeZone();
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
        csvMoment(r.createdAt, zone),
        csvMoment(r.resolutionDueAt, zone),
        isOverdueNow(r, now) ? "Yes" : "No",
        csvMoment(r.firstRespondedAt, zone),
        csvMoment(r.resolvedAt, zone),
        csvMoment(r.closedAt, zone),
        ...customDefs.map((d) => formatCustomValue(d, parseValues(r.customFields)[d.key])),
      ]
        .map(csvCell)
        .join(","),
    );
  }
  // Phase 253: an export carrying PII fields goes into the PII log first (no log, no file).
  const pii = customDefs.filter((d) => d.holdsPii).map((d) => d.label);
  if (pii.length && rows.length) {
    await logPii({ message: `${rows.length} ${rows.length === 1 ? "request" : "requests"} exported from the request list with PII fields: ${listOf(pii)}.`, module: "Requests", subModule: "Export", action: "Export", actorId: user.id });
  }
  return new Response("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="requests-${todayIso(zone, now)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
