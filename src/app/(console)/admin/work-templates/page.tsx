import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

export default async function WorkTemplatesAdmin() {
  await requireAdmin("admin.templates");
  const [checklists, tasks] = await Promise.all([
    db.checklistTemplate.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { _count: { select: { entries: true } } } }),
    db.taskTemplate.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { group: { select: { name: true } } } }),
  ]);
  return (
    <div className="space-y-8">
      <div>
        <PageHeader
          title="Checklists and task templates"
          description="Checklists technicians add to requests, and ready-made tasks they add with one click."
          actions={
            <div className="flex flex-wrap gap-2">
              <ButtonLink href="/admin/work-templates/checklist-new">New checklist</ButtonLink>
              <ButtonLink href="/admin/checklist-items" variant="secondary">
                Checklist items
              </ButtonLink>
              <ButtonLink href="/admin/work-templates/task-new" variant="secondary">
                New task template
              </ButtonLink>
            </div>
          }
        />
        <h2 className="mb-2 font-semibold">Checklists</h2>
        <Table head={["Name", "Items", ""]} empty="No checklists yet.">
          {checklists.map((c) => (
            <tr key={c.id}>
              <Td>
                <Link href={`/admin/work-templates/checklist-${c.id}`} className="font-medium text-indigo-700 hover:underline">
                  {c.name}
                </Link>
              </Td>
              <Td className="tabular-nums">{c._count.entries}</Td>
              <Td>{c.isActive ? null : <Badge color="#94a3b8">Inactive</Badge>}</Td>
            </tr>
          ))}
        </Table>
      </div>
      <div>
        <h2 className="mb-2 font-semibold">Task templates</h2>
        <Table head={["Name", "Task", "Group", "Due", ""]} empty="No task templates yet.">
          {tasks.map((t) => (
            <tr key={t.id}>
              <Td>
                <Link href={`/admin/work-templates/task-${t.id}`} className="font-medium text-indigo-700 hover:underline">
                  {t.name}
                </Link>
              </Td>
              <Td>{t.title}</Td>
              <Td>{t.group?.name ?? "—"}</Td>
              <Td>{t.dueInHours ? `${t.dueInHours} h after adding` : "—"}</Td>
              <Td>{t.isActive ? null : <Badge color="#94a3b8">Inactive</Badge>}</Td>
            </tr>
          ))}
        </Table>
      </div>
    </div>
  );
}
