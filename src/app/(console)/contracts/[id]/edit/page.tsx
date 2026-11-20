import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { notFound } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { requireUser } from "@/lib/auth/session";
import { contractWhereFor } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { choiceLabel, listedOrChosen } from "@/lib/kept-choices";
import { saveContractAction } from "../../actions";
import { ContractForm } from "../../contract-form";
import { OverwriteBox } from "@/components/action-form";
import { seenMark, SEEN_FIELD } from "@/lib/edit-collisions";

export default async function EditContractPage({ params }: PageProps<"/contracts/[id]/edit">) {
  const user = await requireUser();
  const { id } = await params;
  const scope = contractWhereFor(user, "edit");
  // Phase 275: what this page has seen, taken before the contract is read (a change in between only asks).
  const seen = await seenMark("Contract", id);
  const contract = scope ? await db.contract.findFirst({ where: { AND: [scope, { id }] }, include: { sites: { select: { siteId: true } }, owner: { select: { id: true, name: true, email: true } } } }) : null;
  if (!contract) notFound();
  // Phase 288: the contract's own type, vendor and people to remind stay choices when switched off
  // since (marked), so saving keeps them.
  const pick = { id: true, name: true, isActive: true } as const;
  const [types, vendors, techs] = await Promise.all([
    db.contractType.findMany({ where: listedOrChosen({ isActive: true }, contract.contractTypeId ? [contract.contractTypeId] : []), orderBy: { name: "asc" }, select: pick }),
    db.vendor.findMany({ where: listedOrChosen({ isActive: true }, contract.vendorId ? [contract.vendorId] : []), orderBy: { name: "asc" }, select: pick }),
    db.user.findMany({ where: listedOrChosen({ userType: "TECHNICIAN" as const, isActive: true }, contract.notifyUserIds), orderBy: { name: "asc" }, select: pick }),
  ]);
  const opt = (r: { id: string; name: string; isActive: boolean }[]) => r.map((x) => ({ value: x.id, label: choiceLabel(x.name, x.isActive) }));
  const back = `/contracts/${id}`;
  return (
    <FormScreen
      title={`Edit ${contract.name}`}
      back={back}
    >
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
        submitLabel={contract.isDraft ? "Save and mark active" : "Save changes"}
        draftButton={contract.isDraft}
        cancelHref={back}
        additional={
          <>
            <RecordFieldInputs defs={await recordFieldDefs("CONTRACT")} values={contract.customFields} />
            <input type="hidden" name={SEEN_FIELD} value={seen.toISOString()} />
            <OverwriteBox href={back} />
          </>
        }
      />
    </FormScreen>
  );
}
