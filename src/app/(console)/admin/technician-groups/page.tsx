import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

export default async function TechnicianGroupsPage() {
  await requireAdmin("admin.users");
  const groups = await db.technicianGroup.findMany({
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    include: { site: true, _count: { select: { members: true } } },
  });
  return (
    <div>
      <PageHeader
        title="Technician groups"
        description="Support queues that requests are assigned to."
        actions={<ButtonLink href="/admin/technician-groups/new">New group</ButtonLink>}
      />
      <Table head={["Group", "Site", "Members", "Email", "Status"]}>
        {groups.map((g) => (
          <tr key={g.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/technician-groups/${g.id}`} className="font-medium text-indigo-700 hover:underline">
                {g.name}
              </Link>
              {g.description ? <div className="text-xs text-slate-500">{g.description}</div> : null}
            </Td>
            <Td>{g.site?.name ?? "All sites"}</Td>
            <Td>{g._count.members}</Td>
            <Td>{g.email ?? "—"}</Td>
            <Td>{g.isActive ? <Badge color="#16a34a">Active</Badge> : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
