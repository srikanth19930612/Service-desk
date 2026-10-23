import { getCurrentUser } from "@/lib/auth/session";
import { csvLine } from "@/lib/csv-out";
import { weekDays, weekStart } from "@/lib/scheduler";
import { appTimeZone } from "@/lib/time";
import { canSeeOthers, timesheet, TimesheetError } from "@/lib/timesheets";
import { firstWeekday } from "@/lib/instance";

/** The timesheet as CSV: one row per record, minutes per day. Same access as the page. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (user.userType !== "TECHNICIAN") return new Response("Forbidden", { status: 403 });
  const sp = new URL(request.url).searchParams;
  const start = weekStart(sp.get("week"), appTimeZone(), await firstWeekday());
  const techId = canSeeOthers(user) && sp.get("tech") ? sp.get("tech")! : user.id;
  let sheet;
  try {
    sheet = await timesheet(user, techId, start);
  } catch (err) {
    if (err instanceof TimesheetError) return new Response(err.message, { status: 403 });
    throw err;
  }
  const days = weekDays(start).map((d) => d.toISODate());
  const lines = [csvLine(["Module", "Reference", "Title", ...days.map((d) => `${d} (minutes)`), "Total (minutes)"])];
  for (const r of sheet.rows) lines.push(csvLine([r.module, r.ref, r.title, ...r.minutes, r.total]));
  if (sheet.hidden.some(Boolean)) lines.push(csvLine(["", "", "Records you cannot open", ...sheet.hidden, sheet.hidden.reduce((a, b) => a + b, 0)]));
  lines.push(csvLine(["", "", "Total", ...sheet.perDay, sheet.total]));
  return new Response("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="timesheet-${start.toISODate()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
