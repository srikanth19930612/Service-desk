import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

export default async function TemplatesPage() {
  await requireAdmin("admin.templates");
  const templates = await db.requestTemplate.findMany({
    orderBy: [{ kind: "asc" }, { name: "asc" }],
    include: { _count: { select: { requests: true } } },
  });
  return (
    <div>
      <PageHeader
        title="Request templates"
        description="Pre-filled forms for common requests. Each kind has one default template."
        actions={<ButtonLink href="/admin/templates/new">New template</ButtonLink>}
      />
      <Table head={["Template", "Kind", "Shown to requesters", "Requests", "Status"]}>
        {templates.map((t) => (
          <tr key={t.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/templates/${t.id}`} className="font-medium text-indigo-700 hover:underline">
                {t.name}
              </Link>{" "}
              {t.isDefault ? <Badge color="#4f46e5">Default</Badge> : null}
              {t.description ? <div className="text-xs text-slate-500">{t.description}</div> : null}
            </Td>
            <Td>{t.kind === "INCIDENT" ? "Incident" : "Service request"}</Td>
            <Td>{t.showToRequester ? "Yes" : "No"}</Td>
            <Td>{t._count.requests}</Td>
            <Td>{t.isActive ? <Badge color="#16a34a">Active</Badge> : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
