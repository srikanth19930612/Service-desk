import Link from "next/link";
import { PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { isWizardModule, WIZARD_MODULES } from "@/lib/imports/wizard";
import { formatDateTime } from "@/lib/time";

const OTHER: Record<string, string> = { users: "Users", assets: "Assets" };

export default async function ImportHistoryPage() {
  await requireAdmin("admin.data");
  const runs = await db.importRun.findMany({ orderBy: { createdAt: "desc" }, take: 200, include: { createdBy: { select: { name: true } } } });
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader
        title="Import history"
        description="Every CSV import: what was loaded, from which file, by whom and how many rows."
        actions={
          <Link href="/admin/import" className="text-sm text-indigo-700 hover:underline">
            Import data
          </Link>
        }
      />
      <Table head={["When", "What", "File", "Rows", "Added", "Updated", "By"]} empty="Nothing has been imported yet.">
        {runs.map((r) => (
          <tr key={r.id}>
            <Td className="whitespace-nowrap">{formatDateTime(r.createdAt)}</Td>
            <Td>{isWizardModule(r.module) ? WIZARD_MODULES[r.module].label : (OTHER[r.module] ?? r.module)}</Td>
            <Td className="max-w-56 truncate">{r.fileName}</Td>
            <Td className="tabular-nums">{r.rows}</Td>
            <Td className="tabular-nums">{r.created}</Td>
            <Td className="tabular-nums">{r.updated}</Td>
            <Td>{r.createdBy?.name ?? "—"}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
