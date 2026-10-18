import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { contractWhereFor } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { saveContractAction } from "../../actions";
import { ContractForm } from "../../contract-form";

export default async function EditContractPage({ params }: PageProps<"/contracts/[id]/edit">) {
  const user = await requireUser();
  const { id } = await params;
  const scope = contractWhereFor(user, "edit");
  const contract = scope ? await db.contract.findFirst({ where: { AND: [scope, { id }] }, include: { sites: { select: { siteId: true } }, owner: { select: { id: true, name: true, email: true } } } }) : null;
  if (!contract) notFound();
  const [types, vendors, techs] = await Promise.all([
    db.contractType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.vendor.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const opt = (r: { id: string; name: string }[]) => r.map((x) => ({ value: x.id, label: x.name }));
  return (
    <div>
      <Link href={`/contracts/${id}`} className="text-sm text-indigo-700 hover:underline">
        ← {contract.name}
      </Link>
      <PageHeader title={`Edit ${contract.name}`} />
      <ContractForm
        parents={(await db.contract.findMany({ where: { isDeleted: false }, orderBy: { name: "asc" }, select: { id: true, name: true } })).filter((x) => x.id !== contract.id).map((x) => ({ value: x.id, label: x.name }))}
        sites={(await db.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })).map((x) => ({ value: x.id, label: x.name }))}
        siteIds={contract.sites.map((s) => s.siteId)}
        action={saveContractAction.bind(null, id)}
        types={opt(types)}
        vendors={opt(vendors)}
        technicians={opt(techs)}
        values={contract}
        owner={contract.owner}
        submitLabel="Save changes"
        additional={<RecordFieldInputs defs={await recordFieldDefs("CONTRACT")} values={contract.customFields} />}
      />
    </div>
  );
}
