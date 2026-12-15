import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { RESPONSE_KIND_LABEL } from "@/lib/requests/response-templates";

export default async function ResponseTemplatesAdmin() {
  await requireAdmin("admin.templates");
  const [rows, groups] = await Promise.all([
    db.responseTemplate.findMany({ orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { name: "asc" }] }),
    db.technicianGroup.findMany({ select: { id: true, name: true } }),
  ]);
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  return (
    <div>
      <PageHeader
        title="Reply and resolution templates"
        description="Canned text technicians can insert into a reply, a resolution or a live chat. Placeholders are filled in for the request or the chat."
        actions={<ButtonLink href="/admin/response-templates/new">New template</ButtonLink>}
      />
      <Table head={["Name", "Used for", "Available to", ""]} empty="No templates yet.">
        {rows.map((t) => (
          <tr key={t.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/response-templates/${t.id}`} className="font-medium text-indigo-700 hover:underline">
                {t.name}
              </Link>
            </Td>
            <Td>{RESPONSE_KIND_LABEL[t.kind]}</Td>
            <Td>{t.groupIds.length ? t.groupIds.map((g) => groupName.get(g) ?? "Removed group").join(", ") : "All technicians"}</Td>
            <Td>{t.isActive ? null : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
