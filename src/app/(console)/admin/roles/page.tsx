import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

export default async function RolesPage() {
  await requireAdmin("admin.users");
  const roles = await db.role.findMany({
    orderBy: [{ isSystem: "desc" }, { name: "asc" }],
    include: { _count: { select: { users: true, permissions: true } } },
  });
  return (
    <div>
      <PageHeader
        title="Roles"
        description="Permission sets assigned to technicians."
        actions={<ButtonLink href="/admin/roles/new">New role</ButtonLink>}
      />
      <Table head={["Role", "Description", "Permissions", "Users", ""]}>
        {roles.map((r) => (
          <tr key={r.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/roles/${r.id}`} className="font-medium text-indigo-700 hover:underline">
                {r.name}
              </Link>
            </Td>
            <Td className="text-slate-500">{r.description}</Td>
            <Td>{r._count.permissions}</Td>
            <Td>{r._count.users}</Td>
            <Td>{r.isSystem ? <Badge>System</Badge> : null}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
