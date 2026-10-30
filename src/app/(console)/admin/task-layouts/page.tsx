import Link from "next/link";
import { Star } from "lucide-react";
import { ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { listTaskLayouts, STANDARD_LAYOUT_NAME } from "@/lib/tasks/layout-store";

export default async function TaskLayoutsPage() {
  await requireAdmin("admin.templates");
  const rows = await listTaskLayouts();
  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader
        title="Task layouts"
        description="How task forms are arranged: their fields in sections. A task added from a template uses the template's layout, every other request, problem, change and release task, and every standalone activity, the default one."
        actions={<ButtonLink href="/admin/task-layouts/new">New task layout</ButtonLink>}
      />
      <Table head={["Name", "Associated task templates", ""]}>
        {rows.some((r) => r.isDefault) ? null : (
          <tr>
            <Td>
              <Link href="/admin/task-layouts/standard" className="font-medium text-indigo-700 hover:underline">
                {STANDARD_LAYOUT_NAME}
              </Link>
              <div className="text-xs text-slate-500">The standard arrangement, used until another default is saved.</div>
            </Td>
            <Td>—</Td>
            <Td>
              <span className="inline-flex items-center gap-1 text-xs text-amber-700">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden /> Default
              </span>
            </Td>
          </tr>
        )}
        {rows.map((r) => (
          <tr key={r.id}>
            <Td>
              <Link href={`/admin/task-layouts/${r.id}`} className="font-medium text-indigo-700 hover:underline">
                {r.name}
              </Link>
              {r.comments ? <div className="text-xs text-slate-500">{r.comments}</div> : null}
            </Td>
            <Td>{r._count.templates}</Td>
            <Td>
              {r.isDefault ? (
                <span className="inline-flex items-center gap-1 text-xs text-amber-700">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden /> Default
                </span>
              ) : null}
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
