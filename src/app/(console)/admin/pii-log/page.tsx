import Link from "next/link";
import { DownloadLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parsePiiLogParams, PII_LOG_PAGE_SIZE, piiLogQuery, piiLogWhere } from "@/lib/privacy/pii-log";
import { pageNumber } from "@/lib/record-number";
import { RANGES, type RangeKey } from "@/lib/requests/queries";
import { formatDateTime } from "@/lib/time";

const control = "h-[2rem] rounded border border-sd-input bg-white px-2 text-[0.8667rem]";

/** Phase 253: Setup > PII log, the reference's PII/ePHI Log. */
export default async function PiiLogPage({ searchParams }: PageProps<"/admin/pii-log">) {
  await requireAdmin("admin.data");
  const sp = await searchParams;
  const p = parsePiiLogParams(sp);
  const page = pageNumber(sp.page);
  const where = piiLogWhere(p);
  const [rows, total, modules] = await Promise.all([
    db.piiLog.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (page - 1) * PII_LOG_PAGE_SIZE, take: PII_LOG_PAGE_SIZE, include: { actor: { select: { name: true } } } }),
    db.piiLog.count({ where }),
    db.piiLog.findMany({ distinct: ["module"], select: { module: true }, orderBy: { module: "asc" } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PII_LOG_PAGE_SIZE));
  const query = piiLogQuery(p);

  return (
    <div>
      <PageHeader
        title="PII log"
        description="What was done with personal information: fields marked as holding it, the privacy settings, people anonymized and their data erased, and exports that carried it. Entries never hold the values themselves, and are kept."
      />
      <form aria-label="Filter the PII log" className="mb-3 flex flex-wrap items-end gap-2 text-[0.8667rem]">
        <input name="q" defaultValue={p.q} placeholder="Filter by message" aria-label="Filter by message" className={`${control} w-64`} />
        <select name="module" defaultValue={p.module} aria-label="Module" className={control}>
          <option value="">All modules</option>
          {modules.map((m) => (
            <option key={m.module} value={m.module}>
              {m.module}
            </option>
          ))}
        </select>
        <select name="range" defaultValue={p.range} aria-label="Time range" className={control}>
          <option value="">All</option>
          {(Object.keys(RANGES) as RangeKey[]).map((k) => (
            <option key={k} value={k}>
              {RANGES[k]}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-slate-600">
          From <input type="date" name="from" defaultValue={p.from} className={control} />
        </label>
        <label className="flex items-center gap-1 text-slate-600">
          To <input type="date" name="to" defaultValue={p.to} className={control} />
        </label>
        <button className="h-[2rem] rounded border border-sd-input bg-white px-3 hover:bg-slate-50">Filter</button>
        {query ? (
          <Link href="/admin/pii-log" className="px-1 text-sd-muted hover:underline">
            Clear
          </Link>
        ) : null}
        <DownloadLink href={`/admin/pii-log/export${query}`} className="ml-auto">
          Export CSV
        </DownloadLink>
      </form>
      <p className="mb-3 text-sm text-slate-600">{total} entries</p>
      <Table head={["PII log message", "Module", "Sub module", "Action", "Type", "Time of occurrence", "Performed by"]} empty="No entries.">
        {rows.map((r) => (
          <tr key={r.id}>
            <Td className="max-w-lg">{r.message}</Td>
            <Td>{r.module}</Td>
            <Td>{r.subModule ?? "—"}</Td>
            <Td>{r.action}</Td>
            <Td>{r.type}</Td>
            <Td className="whitespace-nowrap">{formatDateTime(r.createdAt)}</Td>
            <Td>{r.actor?.name ?? "System"}</Td>
          </tr>
        ))}
      </Table>
      {pages > 1 ? (
        <div className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 ? (
            <Link href={`/admin/pii-log${piiLogQuery(p, page - 1) || "?"}`} className="text-indigo-700">
              ← Previous
            </Link>
          ) : null}
          <span>
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link href={`/admin/pii-log${piiLogQuery(p, page + 1)}`} className="text-indigo-700">
              Next →
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
