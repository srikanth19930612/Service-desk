import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { templateTasks } from "@/lib/problems/templates";

export default async function ProblemTemplatesAdmin() {
  await requireAdmin("admin.templates");
  const rows = await db.problemTemplate.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { _count: { select: { problems: true } } } });
  return (
    <div>
      <PageHeader
        title="Problem templates"
        description="Starting values for new problems, and tasks added when a problem is created from the template."
        actions={<ButtonLink href="/admin/problem-templates/new">New template</ButtonLink>}
      />
      <Table head={["Name", "Tasks", "Problems", ""]} empty="No problem templates yet.">
        {rows.map((t) => (
          <tr key={t.id}>
            <Td>
              <Link href={`/admin/problem-templates/${t.id}`} className="font-medium text-indigo-700 hover:underline">
                {t.name}
              </Link>
            </Td>
            <Td className="tabular-nums">{templateTasks(t.tasks).length}</Td>
            <Td className="tabular-nums">{t._count.problems}</Td>
            <Td>{t.isActive ? null : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
