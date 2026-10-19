import { notFound, redirect } from "next/navigation";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { FormScreen } from "@/components/screens";
import { ButtonLink } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { saveLicenseAction } from "../../../actions";
import { LicenseForm } from "../../../license-form";
import { licenseTypeOptions } from "@/lib/assets/software";

export default async function EditLicensePage({ params }: PageProps<"/assets/software/licenses/[id]/edit">) {
  const user = await requireUser();
  if (!can(user, "assets", "edit")) redirect("/forbidden");
  const { id } = await params;
  const [license, software, vendors, contracts] = await Promise.all([
    db.softwareLicense.findUnique({ where: { id } }),
    db.software.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.vendor.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.contract.findMany({ where: { isDeleted: false }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!license) notFound();
  // The stored key is never sent back into the form.
  const { licenseKey, ...values } = license;
  const back = `/assets/software/licenses/${id}`;
  return (
    <FormScreen
      title={`Edit ${license.name}`}
      right={
        <ButtonLink href={back} variant="secondary">
          Cancel
        </ButtonLink>
      }
    >
      <LicenseForm
        action={saveLicenseAction.bind(null, id)}
        software={software.map((s) => ({ value: s.id, label: s.name }))}
        vendors={vendors.map((v) => ({ value: v.id, label: v.name }))}
        contracts={contracts.map((c) => ({ value: c.id, label: c.name }))}
        licenseTypes={await licenseTypeOptions(license.licenseTypeId)}
        values={values}
        hasKey={Boolean(licenseKey)}
        canSeeKey={can(user, "admin.assets", "manage")}
        submitLabel="Save changes"
        cancelHref={back}
        additional={<RecordFieldInputs defs={await recordFieldDefs("LICENSE")} values={license.customFields} />}
      />
    </FormScreen>
  );
}
