import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

export default async function SitesPage() {
  await requireAdmin("admin.organization");
  const sites = await db.site.findMany({
    orderBy: { name: "asc" },
    include: { region: true, operationalHours: true, holidayGroup: true, _count: { select: { users: true } } },
  });
  return (
    <div>
      <PageHeader
        title="Sites"
        description="Locations with their own time zone, working hours and holidays."
        actions={<ButtonLink href="/admin/sites/new">New site</ButtonLink>}
      />
      <Table head={["Name", "Region", "Time zone", "Operational hours", "Holidays", "Users", "Status"]}>
        {sites.map((s) => (
          <tr key={s.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/sites/${s.id}`} className="font-medium text-indigo-700 hover:underline">
                {s.name}
              </Link>
            </Td>
            <Td>{s.region?.name ?? "—"}</Td>
            <Td>{s.timeZone}</Td>
            <Td>{s.operationalHours?.name ?? "—"}</Td>
            <Td>{s.holidayGroup?.name ?? "—"}</Td>
            <Td>{s._count.users}</Td>
            <Td>{s.isActive ? <Badge color="#16a34a">Active</Badge> : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
