import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

export default async function HolidayGroupsPage() {
  await requireAdmin("admin.organization");
  const groups = await db.holidayGroup.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { holidays: true, sites: true } } },
  });
  return (
    <div>
      <PageHeader
        title="Holiday groups"
        description="Non-working days excluded from SLA calculations."
        actions={<ButtonLink href="/admin/holidays/new">New holiday group</ButtonLink>}
      />
      <Table head={["Name", "Holidays", "Sites", ""]}>
        {groups.map((g) => (
          <tr key={g.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/holidays/${g.id}`} className="font-medium text-indigo-700 hover:underline">
                {g.name}
              </Link>
            </Td>
            <Td>{g._count.holidays}</Td>
            <Td>{g._count.sites}</Td>
            <Td>{g.isDefault ? <Badge color="#4f46e5">Default</Badge> : null}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
