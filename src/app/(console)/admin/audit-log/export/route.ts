import { AUDIT_EXPORT_LIMIT, auditOrder, auditWhere, parseAuditParams } from "@/lib/audit-log";
import { can, getCurrentUser } from "@/lib/auth/session";
import { csvLine } from "@/lib/csv-out";
import { db } from "@/lib/db";
import { todayIso, viewerTimeZone } from "@/lib/time";

/** The audit log as CSV, with the page's filters. Same access as the page. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!can(user, "admin.data", "manage")) return new Response("Forbidden", { status: 403 });
  const p = parseAuditParams(Object.fromEntries(new URL(request.url).searchParams));
  const rows = await db.auditLog.findMany({
    where: auditWhere(p),
    orderBy: auditOrder(p),
    take: AUDIT_EXPORT_LIMIT,
    include: { actor: { select: { name: true, email: true } } },
  });
  const lines = [csvLine(["When (UTC)", "Who", "Email", "Operation", "Record type", "Record id", "Details", "From"])];
  for (const r of rows) {
    lines.push(
      csvLine([
        r.createdAt.toISOString(),
        r.actorType === "system" ? "System" : (r.actor?.name ?? ""),
        r.actor?.email ?? "",
        r.action,
        r.entityType,
        r.entityId ?? "",
        r.changes ? JSON.stringify(r.changes) : "",
        r.ipAddress ?? "",
      ]),
    );
  }
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="audit-log-${todayIso(viewerTimeZone())}.csv"`,
    },
  });
}
