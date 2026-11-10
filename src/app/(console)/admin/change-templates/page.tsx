import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { parseTemplateTasks } from "@/lib/changes/templates";
import { db } from "@/lib/db";

export default async function ChangeTemplatesAdmin() {
  await requireAdmin("admin.helpdesk");
  const rows = await db.changeTemplate.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { workflow: { select: { name: true } }, changeType: { select: { name: true } } },
  });
  return (
    <div>
      <PageHeader
        title="Change templates"
        description="Starting points for changes: default values, tasks and workflow. A pre-approved template is a standard change and skips CAB evaluation."
        actions={<ButtonLink href="/admin/change-templates/new">New template</ButtonLink>}
      />
      <Table head={["Name", "Change type", "Workflow", "Tasks", ""]} empty="No change templates yet.">
        {rows.map((t) => (
          <tr key={t.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/change-templates/${t.id}`} className="font-medium text-indigo-700 hover:underline">
                {t.name}
              </Link>
              {t.preApproved ? (
                <span className="ml-2">
                  <Badge color="#16a34a">Pre-approved</Badge>
                </span>
              ) : null}
            </Td>
            <Td>{t.changeType?.name ?? "—"}</Td>
            <Td>{t.workflow?.name ?? "Change type default"}</Td>
            <Td className="tabular-nums">{parseTemplateTasks(t.tasks).length}</Td>
            <Td>{t.isActive ? null : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
