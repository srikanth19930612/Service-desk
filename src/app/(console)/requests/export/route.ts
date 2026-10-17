import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { buildListWhere, isOverdueNow, LIST_INCLUDE, parseListParams, SORTS } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";

const MAX_ROWS = 10_000;

const csvCell = (v: unknown) => {
  let s = v == null ? "" : v instanceof Date ? v.toISOString() : String(v);
  // Neutralise spreadsheet formulas.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const params = parseListParams(Object.fromEntries(new URL(request.url).searchParams));
  const where = buildListWhere(user, params);
  if (!where) return new Response("Forbidden", { status: 403 });

  const [settings, rows] = await Promise.all([
    getSetting("requests"),
    db.request.findMany({
      where,
      include: { ...LIST_INCLUDE, category: { select: { name: true } }, site: { select: { name: true } } },
      orderBy: [SORTS[params.sort].orderBy, { number: "desc" }],
      take: MAX_ROWS,
    }),
  ]);
  const now = new Date();
  const header = ["ID", "Subject", "Kind", "Requester", "Requester email", "Technician", "Group", "Site", "Category", "Status", "Priority", "Created", "Due by", "Overdue", "First response", "Resolved", "Closed"];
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
