import Link from "next/link";
import { DateTime } from "luxon";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { occurrences } from "@/lib/changes/windows";
import { db } from "@/lib/db";
import { daysAgo } from "@/lib/time";

const WEEKDAY = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function describe(w: { recurrence: string; interval: number; weekdays: number[]; startsAt: Date; timeZone: string }) {
  const start = DateTime.fromJSDate(w.startsAt, { zone: w.timeZone });
  const every = w.interval > 1 ? `every ${w.interval} ` : "every ";
  switch (w.recurrence) {
    case "DAILY":
      return `${every}${w.interval > 1 ? "days" : "day"} at ${start.toFormat("HH:mm")}`;
    case "WEEKLY":
      return `${every}${w.interval > 1 ? "weeks" : "week"} on ${(w.weekdays.length ? w.weekdays : [start.weekday]).map((d) => WEEKDAY[d]).join(", ")} at ${start.toFormat("HH:mm")}`;
    case "MONTHLY":
      return `${every}${w.interval > 1 ? "months" : "month"} on day ${start.day} at ${start.toFormat("HH:mm")}`;
    default:
      return `once, ${start.toFormat("d LLL yyyy HH:mm")}`;
  }
}

export default async function ChangeWindowsPage() {
  await requireAdmin("admin.helpdesk");
  const windows = await db.changeWindow.findMany({ orderBy: [{ kind: "asc" }, { name: "asc" }] });
  const now = daysAgo(0);
  const horizon = new Date(now.getTime() + 400 * 86_400_000);

  return (
    <div>
      <PageHeader
        title="Freeze and maintenance windows"
        description="Changes scheduled in a freeze window are flagged (or blocked, per the settings). When maintenance windows apply, changes outside them are flagged."
        actions={<ButtonLink href="/admin/change-windows/new">New window</ButtonLink>}
      />
      <Table head={["Name", "Kind", "Repeats", "Length", "Next", "Applies to", "Active"]} empty="No windows yet.">
        {windows.map((w) => {
          const next = occurrences(w, now, horizon)[0];
          return (
            <tr key={w.id}>
              <Td>
                <Link href={`/admin/change-windows/${w.id}`} className="font-medium text-indigo-700 hover:underline">
                  {w.name}
                </Link>
              </Td>
              <Td>{w.kind === "FREEZE" ? <Badge color="#dc2626">Freeze</Badge> : <Badge color="#16a34a">Maintenance</Badge>}</Td>
              <Td className="text-xs">
                {describe(w)} ({w.timeZone})
              </Td>
              <Td className="whitespace-nowrap">{w.durationMinutes >= 60 ? `${Math.round((w.durationMinutes / 60) * 10) / 10} h` : `${w.durationMinutes} min`}</Td>
              <Td className="whitespace-nowrap text-xs">{next ? DateTime.fromJSDate(next.start, { zone: w.timeZone }).toFormat("d LLL yyyy HH:mm") : "—"}</Td>
              <Td className="text-xs">{w.changeTypeIds.length ? `${w.changeTypeIds.length} change type(s)` : "All changes"}</Td>
              <Td>{w.isActive ? "Yes" : "No"}</Td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}
