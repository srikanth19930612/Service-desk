import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { releaseTemplateTasks } from "@/lib/releases/templates";

export default async function ReleaseTemplatesAdmin() {
  await requireAdmin("admin.helpdesk");
  const rows = await db.releaseTemplate.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { _count: { select: { releases: true } } } });
  return (
    <div>
      <PageHeader
        title="Release templates"
        description="Starting values for new releases, and stage tasks added when a release is created from the template."
        actions={<ButtonLink href="/admin/release-templates/new">New template</ButtonLink>}
      />
      <Table head={["Name", "Tasks", "Releases", ""]} empty="No release templates yet.">
        {rows.map((t) => (
          <tr key={t.id}>
            <Td>
              <Link href={`/admin/release-templates/${t.id}`} className="font-medium text-indigo-700 hover:underline">
                {t.name}
              </Link>
            </Td>
            <Td className="tabular-nums">{releaseTemplateTasks(t.tasks).length}</Td>
            <Td className="tabular-nums">{t._count.releases}</Td>
            <Td>{t.isActive ? null : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
