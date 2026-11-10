import Link from "next/link";
import { ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

export default async function DepartmentsPage() {
  await requireAdmin("admin.organization");
  const departments = await db.department.findMany({
    orderBy: [{ site: { name: "asc" } }, { name: "asc" }],
    include: { site: true, head: true, _count: { select: { users: true } } },
  });
  return (
    <div>
      <PageHeader
        title="Departments"
        description="Organisational units that requesters belong to."
        actions={<ButtonLink href="/admin/departments/new">New department</ButtonLink>}
      />
      <Table head={["Name", "Site", "Head", "Members", "Description"]}>
        {departments.map((d) => (
          <tr key={d.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/departments/${d.id}`} className="font-medium text-indigo-700 hover:underline">
                {d.name}
              </Link>
            </Td>
            <Td>{d.site?.name ?? "All sites"}</Td>
            <Td>{d.head?.name ?? "—"}</Td>
            <Td>{d._count.users}</Td>
            <Td className="text-slate-500">{d.description ?? ""}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
