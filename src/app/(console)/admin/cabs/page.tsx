import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

export default async function CabsPage() {
  await requireAdmin("admin.helpdesk");
  const cabs = await db.cab.findMany({ orderBy: { name: "asc" }, include: { members: { include: { user: { select: { name: true } } } } } });
  return (
    <div>
      <PageHeader
        title="Change advisory boards"
        description="The people who approve changes during CAB evaluation. Members do not need console access; they decide on the approvals page."
        actions={<ButtonLink href="/admin/cabs/new">New CAB</ButtonLink>}
      />
      <Table head={["Name", "Members", "Active"]} empty="No CABs yet.">
        {cabs.map((c) => (
          <tr key={c.id}>
            <Td>
              <Link href={`/admin/cabs/${c.id}`} className="font-medium text-indigo-700 hover:underline">
                {c.name}
              </Link>
              {c.description ? <div className="text-xs text-slate-500">{c.description}</div> : null}
            </Td>
            <Td>{c.members.length ? c.members.map((m) => m.user.name).join(", ") : <span className="text-amber-700">No members</span>}</Td>
            <Td>{c.isActive ? <Badge color="#16a34a">Active</Badge> : <Badge>Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
