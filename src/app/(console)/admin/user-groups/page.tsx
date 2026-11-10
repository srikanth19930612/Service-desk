import Link from "next/link";
import { ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

export default async function UserGroupsPage() {
  await requireAdmin("admin.users");
  const groups = await db.userGroup.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { members: true } } } });
  return (
    <div>
      <PageHeader
        title="User groups"
        description="Groups of requesters, used for template visibility, approvals and announcements."
        actions={<ButtonLink href="/admin/user-groups/new">New user group</ButtonLink>}
      />
      <Table head={["Group", "Members", "Description"]}>
        {groups.map((g) => (
          <tr key={g.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/user-groups/${g.id}`} className="font-medium text-indigo-700 hover:underline">
                {g.name}
              </Link>
            </Td>
            <Td>{g._count.members}</Td>
            <Td className="text-slate-500">{g.description}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
