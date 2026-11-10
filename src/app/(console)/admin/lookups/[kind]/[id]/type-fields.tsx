import Link from "next/link";
import { ButtonLink, Table, Td } from "@/components/ui";
import { db } from "@/lib/db";
import { CUSTOM_FIELD_TYPE_LABEL } from "@/lib/requests/custom-field-labels";

/** A product type's own asset fields (the reference's Fields tab), after those for every asset. */
export async function ProductTypeFields({ productTypeId }: { productTypeId: string }) {
  const [own, shared] = await Promise.all([
    db.recordField.findMany({ where: { module: "ASSET", productTypeId }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
    db.recordField.count({ where: { module: "ASSET", productTypeId: null, isActive: true } }),
  ]);
  return (
    <section id="fields" className="mt-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[1rem] font-semibold text-sd-title">Fields</h2>
        <ButtonLink href={`/admin/record-fields/new?module=ASSET&productType=${productTypeId}`} variant="secondary">
          New field for this type
        </ButtonLink>
      </div>
      <p className="text-sm text-slate-600">
        Assets of this type show these fields after the {shared} field{shared === 1 ? "" : "s"} for{" "}
        <Link href="/admin/record-fields?module=ASSET" className="text-indigo-700 hover:underline">
          every asset
        </Link>
        .
      </p>
      <Table head={["Label", "Type", ""]} empty="No fields of its own yet.">
        {own.map((f) => (
          <tr key={f.id}>
            <Td>
              <Link href={`/admin/record-fields/${f.id}`} className="font-medium text-indigo-700 hover:underline">
                {f.label}
              </Link>
              {f.required ? <span className="ml-2 text-xs text-slate-500">Mandatory</span> : null}
            </Td>
            <Td>{CUSTOM_FIELD_TYPE_LABEL[f.type]}</Td>
            <Td className="text-xs text-slate-500">{f.isActive ? "" : "Inactive"}</Td>
          </tr>
        ))}
      </Table>
    </section>
  );
}
