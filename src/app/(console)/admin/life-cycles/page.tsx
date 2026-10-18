import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

export default async function LifeCyclesAdmin() {
  await requireAdmin("admin.helpdesk");
  const cycles = await db.lifeCycle.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { transitions: true } }, templates: { select: { name: true }, orderBy: { name: "asc" } } },
  });
  return (
    <div>
      <PageHeader
        title="Request life cycles"
        description="A life cycle lists the status changes a request may make, who may make each one and what must be filled in first. Attach it to request templates; requests from other templates change status freely."
        actions={<ButtonLink href="/admin/life-cycles/new">New life cycle</ButtonLink>}
      />
      <Table head={["Life cycle", "Moves", "Used by templates", ""]} empty="No life cycles yet.">
        {cycles.map((c) => (
          <tr key={c.id}>
            <Td>
              <Link href={`/admin/life-cycles/${c.id}`} className="font-medium text-indigo-700 hover:underline">
                {c.name}
              </Link>
              {c.description ? <p className="text-xs text-slate-500">{c.description}</p> : null}
            </Td>
            <Td className="tabular-nums">{c._count.transitions}</Td>
            <Td>{c.templates.length ? c.templates.map((t) => t.name).join(", ") : <span className="text-slate-400">None</span>}</Td>
            <Td>{c.isActive ? null : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
