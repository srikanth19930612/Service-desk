import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { pageNumber } from "@/lib/record-number";

const PAGE_SIZE = 100;

export default async function AuditLogPage({ searchParams }: PageProps<"/admin/audit-log">) {
  await requireAdmin("admin.data");
  const sp = await searchParams;
  const entity = typeof sp.entity === "string" ? sp.entity : "";
  const page = pageNumber(sp.page);
  const where: Prisma.AuditLogWhereInput = entity ? { entityType: entity } : {};
  const [rows, total, entityTypes] = await Promise.all([
    db.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { actor: { select: { name: true, email: true } } },
    }),
    db.auditLog.count({ where }),
    db.auditLog.findMany({ distinct: ["entityType"], select: { entityType: true }, orderBy: { entityType: "asc" } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const qs = (p: number) => `?${entity ? `entity=${encodeURIComponent(entity)}&` : ""}page=${p}`;

  return (
    <div>
      <PageHeader title="Audit log" description={`${total} entries. Every change and sign-in is recorded here.`} />
      <form className="mb-4 flex gap-2">
        <select name="entity" defaultValue={entity} aria-label="Filter by record type" className="rounded-md border border-slate-300 px-2 py-1.5 text-sm">
          <option value="">All record types</option>
          {entityTypes.map((e) => (
            <option key={e.entityType} value={e.entityType}>
              {e.entityType}
            </option>
          ))}
        </select>
        <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Filter</button>
      </form>
      <Table head={["When", "Who", "Action", "Record", "Details"]}>
        {rows.map((r) => (
          <tr key={r.id}>
            <Td className="whitespace-nowrap">{formatDateTime(r.createdAt)}</Td>
            <Td>{r.actorType === "system" ? "System" : (r.actor?.name ?? "—")}</Td>
            <Td>{r.action}</Td>
            <Td className="whitespace-nowrap">
              {r.entityType}
              {r.entityId ? <span className="text-xs text-slate-400"> {r.entityId.slice(-8)}</span> : null}
            </Td>
            <Td>
              {r.changes ? (
                <details>
                  <summary className="cursor-pointer text-xs text-indigo-700">Show</summary>
                  <pre className="mt-1 max-w-xl overflow-x-auto rounded bg-slate-50 p-2 text-xs">{JSON.stringify(r.changes, null, 2)}</pre>
                </details>
              ) : null}
            </Td>
          </tr>
        ))}
      </Table>
      {pages > 1 ? (
        <div className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 ? <Link href={qs(page - 1)} className="text-indigo-700">← Newer</Link> : null}
          <span>
            Page {page} of {pages}
          </span>
          {page < pages ? <Link href={qs(page + 1)} className="text-indigo-700">Older →</Link> : null}
        </div>
      ) : null}
    </div>
  );
}
