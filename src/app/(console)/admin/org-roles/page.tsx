import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { ORG_LEVEL_LABEL } from "@/lib/org-roles";

export default async function OrgRolesPage() {
  await requireAdmin("admin.organization");
  const roles = await db.orgRole.findMany({ orderBy: [{ level: "asc" }, { name: "asc" }], include: { _count: { select: { holders: true } } } });
  return (
    <div>
      <PageHeader
        title="Organization roles"
        description="Roles such as CEO, Site Manager or Department Head, each held by one person per organisation, region, site, department or technician group. Use them as approvers on request templates and as email recipients in business rules (role:Name)."
        actions={<ButtonLink href="/admin/org-roles/new">New role</ButtonLink>}
      />
      <Table head={["Role", "Level", "Held in", ""]} empty="No organization roles yet.">
        {roles.map((r) => (
          <tr key={r.id}>
            <Td>
              <Link href={`/admin/org-roles/${r.id}`} className="font-medium text-indigo-700 hover:underline">
                {r.name}
              </Link>
              {r.description ? <p className="text-xs text-slate-500">{r.description}</p> : null}
            </Td>
            <Td>{ORG_LEVEL_LABEL[r.level]}</Td>
            <Td className="tabular-nums">{r._count.holders}</Td>
            <Td>{r.isActive ? null : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
