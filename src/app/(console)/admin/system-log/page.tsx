import Link from "next/link";
import { ActionForm, ConfirmButton } from "@/components/action-form";
import { Badge, DownloadLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { pageNumber } from "@/lib/record-number";
import { RANGES, type RangeKey } from "@/lib/requests/queries";
import { retentionSettings } from "@/lib/retention";
import { parseSystemLogParams, SYSTEM_LOG_PAGE_SIZE, systemLogQuery, systemLogWhere } from "@/lib/system-log";
import { formatDateTime } from "@/lib/time";
import { deleteAllSystemLogsAction, deleteSystemLogsAction } from "./actions";

const control = "h-[2rem] rounded border border-sd-input bg-white px-2 text-[0.8667rem]";

export default async function SystemLogPage({ searchParams }: PageProps<"/admin/system-log">) {
  await requireAdmin("admin.data");
  const sp = await searchParams;
  const p = parseSystemLogParams(sp);
  const page = pageNumber(sp.page);
  const where = systemLogWhere(p);
  const [rows, total, modules] = await Promise.all([
    db.systemLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * SYSTEM_LOG_PAGE_SIZE,
      take: SYSTEM_LOG_PAGE_SIZE,
      include: { actor: { select: { name: true } } },
    }),
    db.systemLog.count({ where }),
    db.systemLog.findMany({ distinct: ["module"], select: { module: true }, orderBy: { module: "asc" } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / SYSTEM_LOG_PAGE_SIZE));
  const query = systemLogQuery(p);

  return (
    <div>
      <PageHeader
        title="System log"
        description={`What the system did on its own: scheduled jobs that changed something, their failures and mail that could not be sent. Kept ${(await retentionSettings()).systemLogDays} days (Setup > Data retention).`}
      />
      <form aria-label="Filter the system log" className="mb-3 flex flex-wrap items-end gap-2 text-[0.8667rem]">
        <input name="q" defaultValue={p.q} placeholder="Filter by message or cause" aria-label="Filter by message or cause" className={`${control} w-64`} />
        <select name="type" defaultValue={p.type} aria-label="Type" className={control}>
          <option value="">All types</option>
          <option value="INFO">Info</option>
          <option value="ERROR">Error</option>
        </select>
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
          <Link href="/admin/system-log" className="px-1 text-sd-muted hover:underline">
            Clear
          </Link>
        ) : null}
        <DownloadLink href={`/admin/system-log/export${query}`} className="ml-auto">
          Export CSV
        </DownloadLink>
      </form>
      <div className="mb-3 flex items-center gap-3 text-sm">
        <span className="text-slate-600">{total} entries</span>
        {total ? (
          <ConfirmButton
            action={deleteAllSystemLogsAction.bind(null, query.replace(/^\?/, ""))}
            label={query ? "Delete all shown" : "Delete all"}
            variant="ghost"
            confirm={`Delete ${query ? "every entry these filters show" : "every entry"} (${total})?`}
          />
        ) : null}
      </div>
      <ActionForm action={deleteSystemLogsAction} submitLabel="Delete ticked">
        <Table head={["", "System log message", "Module", "Sub module", "Action", "Type", "Time of occurrence", "Probable cause", "Performed by"]} empty="No entries.">
          {rows.map((r) => (
            <tr key={r.id} data-log={r.type}>
              <Td>
                <input type="checkbox" name="id" value={r.id} aria-label={`Select: ${r.message}`} />
              </Td>
              <Td className="max-w-md">{r.message}</Td>
              <Td>{r.module}</Td>
              <Td>{r.subModule ?? "—"}</Td>
              <Td>{r.action ?? "—"}</Td>
              <Td>
                <Badge color={r.type === "ERROR" ? "#dc2626" : "#64748b"}>{r.type === "ERROR" ? "Error" : "Info"}</Badge>
              </Td>
              <Td className="whitespace-nowrap">{formatDateTime(r.createdAt)}</Td>
              <Td className="max-w-xs text-xs text-slate-600">{r.probableCause ?? "—"}</Td>
              <Td>{r.actor?.name ?? "System"}</Td>
            </tr>
          ))}
        </Table>
      </ActionForm>
      {pages > 1 ? (
        <div className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 ? (
            <Link href={`/admin/system-log${systemLogQuery(p, page - 1) || "?"}`} className="text-indigo-700">
              ← Previous
            </Link>
          ) : null}
          <span>
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link href={`/admin/system-log${systemLogQuery(p, page + 1)}`} className="text-indigo-700">
              Next →
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
