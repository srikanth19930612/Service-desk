import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { CI_STATUS_LABEL, ciWhereFor } from "@/lib/cmdb/service";
import { db } from "@/lib/db";

const PAGE_SIZE = 50;

export default async function CmdbPage({ searchParams }: PageProps<"/cmdb">) {
  const user = await requireUser();
  const scope = ciWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const type = typeof sp.type === "string" ? sp.type : "";
  const page = Math.max(1, Number(sp.page) || 1);
  const where: Prisma.CiWhereInput = {
    AND: [scope, q ? { name: { contains: q, mode: "insensitive" } } : {}, type ? { ciTypeId: type } : {}],
  };
  const [rows, total, types] = await Promise.all([
    db.ci.findMany({
      where,
      orderBy: { name: "asc" },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: { ciType: { select: { name: true } }, asset: { select: { id: true, tag: true } }, owner: { select: { name: true } }, _count: { select: { outgoing: true, incoming: true } } },
    }),
    db.ci.count({ where }),
    db.ciType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <div>
      <PageHeader
        title="CMDB"
        description="Configuration items and how they depend on each other."
        actions={can(user, "assets", "create") ? <ButtonLink href="/cmdb/new">New CI</ButtonLink> : null}
      />
      <form className="mb-4 flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Search by name" aria-label="Search CIs" className="w-80 rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
        <select name="type" defaultValue={type} aria-label="CI type" className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm">
          <option value="">All types</option>
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Search</button>
      </form>
      <p className="mb-2 text-sm text-slate-500">
        {total} CI{total === 1 ? "" : "s"}
      </p>
      <Table head={["Name", "Type", "Status", "Asset", "Owner", "Relationships"]} empty="No CIs yet.">
        {rows.map((c) => (
          <tr key={c.id}>
            <Td>
              <Link href={`/cmdb/${c.id}`} className="font-medium text-indigo-700 hover:underline">
                {c.name}
              </Link>
            </Td>
            <Td>{c.ciType.name}</Td>
            <Td>
              <Badge color={CI_STATUS_LABEL[c.status].color}>{CI_STATUS_LABEL[c.status].label}</Badge>
            </Td>
            <Td>
              {c.asset ? (
                <Link href={`/assets/${c.asset.id}`} className="text-indigo-700 hover:underline">
                  {c.asset.tag}
                </Link>
              ) : (
                "—"
              )}
            </Td>
            <Td>{c.owner?.name ?? "—"}</Td>
            <Td className="tabular-nums">{c._count.outgoing + c._count.incoming}</Td>
          </tr>
        ))}
      </Table>
      {total > PAGE_SIZE ? (
        <p className="mt-4 text-sm">
          {page > 1 ? <Link href={`/cmdb?page=${page - 1}&q=${encodeURIComponent(q)}&type=${type}`} className="mr-3 text-indigo-700">← Previous</Link> : null}
          Page {page} of {Math.ceil(total / PAGE_SIZE)}
          {page * PAGE_SIZE < total ? <Link href={`/cmdb?page=${page + 1}&q=${encodeURIComponent(q)}&type=${type}`} className="ml-3 text-indigo-700">Next →</Link> : null}
        </p>
      ) : null}
    </div>
  );
}
