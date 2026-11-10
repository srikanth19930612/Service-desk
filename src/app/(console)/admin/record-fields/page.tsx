import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { RECORD_MODULES } from "@/lib/record-fields";
import { CUSTOM_FIELD_TYPE_LABEL } from "@/lib/requests/custom-field-labels";

export default async function RecordFieldsAdmin({ searchParams }: PageProps<"/admin/record-fields">) {
  await requireAdmin("admin.helpdesk");
  const sp = await searchParams;
  const current = RECORD_MODULES.find((m) => m.module === sp.module) ?? RECORD_MODULES[0];
  const rows = await db.recordField.findMany({ where: { module: current.module }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }], include: { ciType: { select: { name: true } }, productType: { select: { name: true } } } });
  const isCi = current.module === "CI";
  const isAsset = current.module === "ASSET";
  return (
    <div>
      <PageHeader
        title="Additional fields for problems, changes, releases, assets and CIs"
        description="Extra fields on these forms, shown on the record's page and in its history. Request fields are set up separately."
        actions={<ButtonLink href={`/admin/record-fields/new?module=${current.module}`}>New {current.singular} field</ButtonLink>}
      />
      <nav className="mb-4 flex flex-wrap gap-1 text-sm" aria-label="Modules">
        {RECORD_MODULES.map((m) => (
          <Link
            key={m.module}
            href={`/admin/record-fields?module=${m.module}`}
            aria-current={m.module === current.module ? "page" : undefined}
            className={`rounded-md px-2.5 py-1 ${m.module === current.module ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}
          >
            {m.label}
          </Link>
        ))}
      </nav>
      <Table head={["Label", "Key", "Type", ...(isCi ? ["CI type"] : []), ...(isAsset ? ["Product type"] : []), ""]} empty={`No additional fields for ${current.label.toLowerCase()} yet.`}>
        {rows.map((f) => (
          <tr key={f.id}>
            <Td>
              <Link href={`/admin/record-fields/${f.id}`} className="font-medium text-indigo-700 hover:underline">
                {f.label}
              </Link>
              {f.required ? <span className="ml-2 text-xs text-slate-500">Mandatory</span> : null}
            </Td>
            <Td className="font-mono text-xs">{f.key}</Td>
            <Td>{CUSTOM_FIELD_TYPE_LABEL[f.type]}</Td>
            {isCi ? <Td>{f.ciType?.name ?? "—"}</Td> : null}
            {isAsset ? <Td>{f.productType?.name ?? "Every asset"}</Td> : null}
            <Td>{f.isActive ? null : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
