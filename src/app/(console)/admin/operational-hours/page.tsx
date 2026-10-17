import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { WEEKDAYS, formatMinutes } from "@/lib/time";

export default async function OperationalHoursPage() {
  await requireAdmin("admin.organization");
  const rows = await db.operationalHours.findMany({
    orderBy: { name: "asc" },
    include: { days: { orderBy: { weekday: "asc" } }, _count: { select: { sites: true } } },
  });
  return (
    <div>
      <PageHeader
        title="Operational hours"
        description="Working hours used to calculate SLA due dates."
        actions={<ButtonLink href="/admin/operational-hours/new">New schedule</ButtonLink>}
      />
      <Table head={["Name", "Hours", "Sites", ""]}>
        {rows.map((r) => (
          <tr key={r.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/operational-hours/${r.id}`} className="font-medium text-indigo-700 hover:underline">
                {r.name}
              </Link>
            </Td>
            <Td>
              {r.is24x7
                ? "24 x 7"
                : r.days
                    .filter((d) => d.isWorkingDay)
                    .map((d) => `${WEEKDAYS[d.weekday].slice(0, 3)} ${formatMinutes(d.startMinute)}-${formatMinutes(d.endMinute)}`)
                    .join(", ") || "No working days"}
            </Td>
            <Td>{r._count.sites}</Td>
            <Td>{r.isDefault ? <Badge color="#4f46e5">Default</Badge> : null}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
