import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { oneCiWhere } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { ciFieldDefs } from "@/lib/record-fields";
import { saveCiAction } from "../../actions";
import { CiForm } from "../../ci-form";

export default async function EditCiPage({ params }: PageProps<"/cmdb/[id]/edit">) {
  const user = await requireUser();
  const { id } = await params;
  const where = oneCiWhere(user, "edit", id);
  const ci = where ? await db.ci.findFirst({ where, include: { owner: { select: { id: true, name: true, email: true } } } }) : null;
  if (!ci) notFound();
  const [types, sites, defs] = await Promise.all([db.ciType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }), db.site.findMany({ orderBy: { name: "asc" } }), ciFieldDefs(ci.ciTypeId)]);
  return (
    <div>
      <Link href={`/cmdb/${id}`} className="text-sm text-indigo-700 hover:underline">
        ← {ci.name}
      </Link>
      <PageHeader title={`Edit ${ci.name}`} />
      <CiForm
        action={saveCiAction.bind(null, id)}
        types={types.map((t) => ({ value: t.id, label: t.name }))}
        sites={sites.map((s) => ({ value: s.id, label: s.name }))}
        values={ci}
        owner={ci.owner}
        submitLabel="Save changes"
        additional={<RecordFieldInputs defs={defs} values={ci.customFields} typeId={ci.ciTypeId} />}
      />
    </div>
  );
}
