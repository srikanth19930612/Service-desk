import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { EXPORT_ROW_LIMIT, exportModules } from "@/lib/data-export";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { deleteExportAction, exportDataAction } from "./actions";

const STATUS = { RUNNING: ["Running", "#64748b"], DONE: ["Done", "#16a34a"], FAILED: ["Failed", "#dc2626"] } as const;

export default async function ExportDataPage() {
  const user = await requireAdmin("admin.data");
  const modules = exportModules(user);
  const label = new Map(modules.map((m) => [m.key, m.label]));
  const jobs = await db.dataExport.findMany({ orderBy: { createdAt: "desc" }, take: 50, include: { createdBy: { select: { name: true } } } });
  const day = (d: Date | null) => (d ? formatDateTime(d).split(",")[0] : null);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Export data"
        description={`Export the records of one or more modules as CSV or XLSX, at most ${EXPORT_ROW_LIMIT.toLocaleString("en")} rows per module, newest first. Records you cannot see are left out.`}
      />
      <Card className="p-4">
        <h2 className="mb-3 font-semibold">Export data from modules</h2>
        <ActionForm action={exportDataAction} submitLabel="Export">
          <fieldset className="mb-3">
            <legend className="mb-1 text-sm font-medium text-slate-700">Modules</legend>
            <div className="grid gap-1 text-sm sm:grid-cols-3">
              {modules.map((m) => (
                <label key={m.key} className="flex items-center gap-2">
                  <input type="checkbox" name="modules" value={m.key} /> {m.label}
                </label>
              ))}
            </div>
            <FieldError name="modules" />
          </fieldset>
          <div className="flex flex-wrap gap-4">
            <Field label="Created from" name="from" hint="Empty: from the start.">
              <Input name="from" type="date" />
              <FieldError name="from" />
            </Field>
            <Field label="Created to" name="to" hint="Empty: up to today.">
              <Input name="to" type="date" />
              <FieldError name="to" />
            </Field>
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-slate-700">Format</legend>
              <div role="radiogroup" aria-label="Format" className="flex gap-4 pt-1.5 text-sm">
                <label className="flex items-center gap-1.5">
                  <input type="radio" name="format" value="CSV" defaultChecked /> CSV
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="radio" name="format" value="XLSX" /> XLSX
                </label>
              </div>
            </fieldset>
          </div>
          <p className="mb-3 text-xs text-slate-500">Several modules as CSV come as a ZIP file with one CSV per module; as XLSX, one workbook with a sheet per module.</p>
        </ActionForm>
      </Card>
      <Table head={["Download file", "Job date", "User name", "Modules", "Status", ""]} empty="No exports yet.">
        {jobs.map((j) => {
          const counts = (j.counts ?? {}) as Record<string, number>;
          const [statusLabel, color] = STATUS[j.status];
          return (
            <tr key={j.id} data-export={j.id}>
              <Td>
                {j.status === "DONE" && j.fileName ? (
                  // A plain link: the file downloads without a client-side navigation.
                  <a href={`/admin/export-data/${j.id}/file`} download={j.fileName} className="text-indigo-700 hover:underline">
                    {j.fileName}
                  </a>
                ) : (
                  "—"
                )}
              </Td>
              <Td className="whitespace-nowrap">{formatDateTime(j.createdAt)}</Td>
              <Td>{j.createdBy?.name ?? "—"}</Td>
              <Td className="text-sm">
                {j.modules.map((m) => `${label.get(m) ?? m}${m in counts ? ` (${counts[m]})` : ""}`).join(", ")}
                {j.fromDate || j.toDate ? (
                  <div className="text-xs text-slate-500">
                    Created {day(j.fromDate) ?? "…"} – {day(j.toDate) ?? "…"}
                  </div>
                ) : null}
              </Td>
              <Td>
                <Badge color={color}>{statusLabel}</Badge>
                {j.error ? <div className="text-xs text-red-700">{j.error}</div> : null}
              </Td>
              <Td className="text-right">
                <ConfirmButton action={deleteExportAction.bind(null, j.id)} label="Delete" variant="ghost" confirm="Delete this export and its file?" />
              </Td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}
