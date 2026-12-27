import { can, getCurrentUser } from "@/lib/auth/session";
import { csvLine } from "@/lib/csv-out";
import { db } from "@/lib/db";
import { parseSystemLogParams, systemLogWhere } from "@/lib/system-log";
import { todayIso, viewerTimeZone } from "@/lib/time";

/** The System log as CSV, with the page's filters. Same access as the page. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!can(user, "admin.data", "manage")) return new Response("Forbidden", { status: 403 });
  const p = parseSystemLogParams(Object.fromEntries(new URL(request.url).searchParams));
  const rows = await db.systemLog.findMany({ where: systemLogWhere(p), orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 50_000, include: { actor: { select: { name: true } } } });
  const lines = [csvLine(["Time of occurrence (UTC)", "Message", "Module", "Sub module", "Action", "Type", "Probable cause", "Performed by"])];
  for (const r of rows) {
    lines.push(csvLine([r.createdAt.toISOString(), r.message, r.module, r.subModule ?? "", r.action ?? "", r.type, r.probableCause ?? "", r.actor?.name ?? "System"]));
  }
  return new Response(`﻿${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="system-log-${todayIso(viewerTimeZone())}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
