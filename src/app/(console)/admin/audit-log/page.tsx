import Link from "next/link";
import { DateTime } from "luxon";
import { DownloadLink, PageHeader, Table, Td } from "@/components/ui";
import { AUDIT_PAGE_SIZE, auditOrder, auditQuery, auditWhere, parseAuditParams } from "@/lib/audit-log";
import { operationLabel, passwordEntry, recordTypeLabel } from "@/lib/audit-labels";
import { can, requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { pageNumber } from "@/lib/record-number";
import { RANGES, type RangeKey } from "@/lib/requests/queries";
import { appTimeZone, formatDateTime } from "@/lib/time";
import { vaultReady } from "@/lib/vault/box";

const control = "h-[2rem] rounded border border-sd-input bg-white px-2 text-[0.8667rem]";

export default async function AuditLogPage({ searchParams }: PageProps<"/admin/audit-log">) {
  const user = await requireAdmin("admin.data");
  const mayOpen = can(user, "passwords", "view");
  const sp = await searchParams;
  const p = parseAuditParams(sp);
  const page = pageNumber(sp.page);
  const where = auditWhere(p);
  const [rows, total, entityTypes] = await Promise.all([
    db.auditLog.findMany({
      where,
      orderBy: auditOrder(p),
      skip: (page - 1) * AUDIT_PAGE_SIZE,
      take: AUDIT_PAGE_SIZE,
      include: { actor: { select: { name: true, email: true } } },
    }),
    db.auditLog.count({ where }),
    db.auditLog.findMany({ distinct: ["entityType"], select: { entityType: true }, orderBy: { entityType: "asc" } }),
  ]);
  // Offered from the first day Passwords is on, so that the way here from Setup > Password manager says what it shows.
  const types = [...new Set([...entityTypes.map((e) => e.entityType), ...(vaultReady() ? ["Credential"] : [])])].sort((a, b) => recordTypeLabel(a).localeCompare(recordTypeLabel(b)));
  const pages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
  const zone = appTimeZone();
  // Entries are grouped under the day they happened on, as in the reference.
  const dayOf = (d: Date) => DateTime.fromJSDate(d, { zone }).toFormat("cccc, d LLLL yyyy");

  return (
    <div>
      <PageHeader title="Audit log" description={`${total} ${total === 1 ? "entry" : "entries"}. Every change and sign-in is recorded here.`} />
      <form aria-label="Filter the audit log" className="mb-4 flex flex-wrap items-end gap-2 text-[0.8667rem]">
        <input name="q" defaultValue={p.q} placeholder="Filter by operation, record or person" aria-label="Filter by operation, record or person" className={`${control} w-72`} />
        <select name="entity" defaultValue={p.entity} aria-label="Record type" className={control}>
          <option value="">All record types</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {recordTypeLabel(t)}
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
        <select name="order" defaultValue={p.order} aria-label="Order" className={control}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
        <button className="h-[2rem] rounded border border-sd-input bg-white px-3 hover:bg-slate-50">Filter</button>
        {auditQuery(p) ? (
          <Link href="/admin/audit-log" className="px-1 text-sd-muted hover:underline">
            Clear
          </Link>
        ) : null}
        <DownloadLink href={`/admin/audit-log/export${auditQuery(p)}`} className="ml-auto">
          Export CSV
        </DownloadLink>
      </form>
      <p className="mb-2 text-xs text-slate-500">From and To apply with the Custom range time range.</p>
      <Table head={["Time", "Who", "Operation", "Record", "Details"]} empty="No entries match.">
        {rows.map((r, i) => {
          const day = dayOf(r.createdAt);
          const newDay = i === 0 || dayOf(rows[i - 1].createdAt) !== day;
          const kept = passwordEntry(r.action, r.entityType, r.changes);
          return [
            newDay ? (
              <tr key={`${r.id}-day`} data-day>
                <td colSpan={5} className="bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600">
                  {day}
                </td>
              </tr>
            ) : null,
            <tr key={r.id}>
              <Td className="whitespace-nowrap">{formatDateTime(r.createdAt).split(", ").pop()}</Td>
              <Td>
                {r.actorType === "system" ? "System" : (r.actor?.name ?? "—")}
                {r.ipAddress ? <span className="block whitespace-nowrap text-xs text-sd-muted">from {r.ipAddress}</span> : null}
              </Td>
              {/* Phase 394: in words; the code itself, which the export keeps, shows on hover. */}
              <Td title={r.action}>{operationLabel(r.action)}</Td>
              {kept ? (
                <Td>
                  {mayOpen && r.entityType === "Credential" ? (
                    <Link href={`/passwords/${r.entityId}`} className="font-semibold text-sd-title hover:text-indigo-700 hover:underline">
                      {kept.name}
                    </Link>
                  ) : (
                    <span className="font-semibold text-sd-title">{kept.name}</span>
                  )}
                  {kept.place ? <span className="block text-xs text-sd-muted">{kept.place}</span> : null}
                </Td>
              ) : (
                <Td className="whitespace-nowrap">
                  <span title={r.entityType}>{recordTypeLabel(r.entityType)}</span>
                  {r.entityId ? <span className="text-xs text-slate-400"> {r.entityId.slice(-8)}</span> : null}
                </Td>
              )}
              <Td>
                {kept ? (
                  kept.detail
                ) : r.changes ? (
                  <details>
                    <summary className="cursor-pointer text-xs text-indigo-700">Show</summary>
                    <pre className="mt-1 max-w-xl overflow-x-auto rounded bg-slate-50 p-2 text-xs">{JSON.stringify(r.changes, null, 2)}</pre>
                  </details>
                ) : null}
              </Td>
            </tr>,
          ];
        })}
      </Table>
      {pages > 1 ? (
        <div className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 ? (
            <Link href={`/admin/audit-log${auditQuery(p, { page: page - 1 }) || "?"}`} className="text-indigo-700">
              ← Previous
            </Link>
          ) : null}
          <span>
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link href={`/admin/audit-log${auditQuery(p, { page: page + 1 })}`} className="text-indigo-700">
              Next →
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
