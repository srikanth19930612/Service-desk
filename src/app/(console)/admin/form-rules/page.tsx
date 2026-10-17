import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

const SCOPE = { ALL: "All requests", INCIDENT: "Incidents", SERVICE_REQUEST: "Service requests" } as const;

export default async function FormRulesAdmin() {
  await requireAdmin("admin.templates");
  const rows = await db.formRule.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { template: { select: { name: true } } } });
  return (
    <div>
      <PageHeader
        title="Form rules"
        description="Show, hide, require or fill in fields on request forms while people fill them in. The same rules are checked again when the form is saved."
        actions={<ButtonLink href="/admin/form-rules/new">New form rule</ButtonLink>}
      />
      <Table head={["Name", "Applies to", "Order", ""]} empty="No form rules yet.">
        {rows.map((r) => (
          <tr key={r.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/form-rules/${r.id}`} className="font-medium text-indigo-700 hover:underline">
                {r.name}
              </Link>
            </Td>
            <Td>{r.template ? `Template: ${r.template.name}` : SCOPE[r.scope]}</Td>
            <Td className="tabular-nums">{r.sortOrder}</Td>
            <Td>{r.isActive ? null : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
