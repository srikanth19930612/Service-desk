import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { FilterPanel, ListScreen, Paging, ViewSelector, toolButton } from "@/components/screens";
import { Badge, ButtonLink, Table, Td } from "@/components/ui";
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
    <ListScreen
      selector={<ViewSelector title="CMDB" count={`${total} CI${total === 1 ? "" : "s"}`} label="CI views" />}
      right={can(user, "assets", "create") ? <ButtonLink href="/cmdb/new">New CI</ButtonLink> : null}
      toolbar={
        <FilterPanel active={Boolean(q || type)}>
          <form className="flex flex-wrap items-center gap-2">
            <input name="q" defaultValue={q} placeholder="Search by name" aria-label="Search CIs" className="h-[30px] w-80 rounded border border-sd-input px-3 text-[13px]" />
            <select name="type" defaultValue={type} aria-label="CI type" className="h-[30px] rounded border border-sd-input bg-white px-2 text-[13px]">
              <option value="">All types</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button className={toolButton}>Search</button>
          </form>
        </FilterPanel>
      }
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/cmdb?page=${n}&q=${encodeURIComponent(q)}&type=${type}`} />}
    >
      <Table flush head={["Name", "Type", "Status", "Asset", "Owner", "Relationships"]} empty="No CIs yet.">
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
    </ListScreen>
  );
}
