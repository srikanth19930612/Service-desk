import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { CUSTOM_FIELD_TYPE_LABEL } from "@/lib/requests/custom-field-labels";

export default async function CustomFieldsAdmin() {
  await requireAdmin("admin.helpdesk");
  const rows = await db.customField.findMany({ orderBy: [{ sortOrder: "asc" }, { label: "asc" }] });
  return (
    <div>
      <PageHeader
        title="Additional request fields"
        description="Extra fields on incidents and service requests. Request templates can hide them or make them mandatory."
        actions={<ButtonLink href="/admin/custom-fields/new">New field</ButtonLink>}
      />
      <Table head={["Label", "Key", "Type", "Shown to", ""]} empty="No additional fields yet.">
        {rows.map((f) => (
          <tr key={f.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/custom-fields/${f.id}`} className="font-medium text-indigo-700 hover:underline">
                {f.label}
              </Link>
              {f.required ? <span className="ml-1 text-xs text-slate-500">(mandatory)</span> : null}
            </Td>
            <Td className="font-mono text-xs">{f.key}</Td>
            <Td>{CUSTOM_FIELD_TYPE_LABEL[f.type]}</Td>
            <Td>{f.showInPortal ? "Technicians and requesters" : "Technicians"}</Td>
            <Td>{f.isActive ? null : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
