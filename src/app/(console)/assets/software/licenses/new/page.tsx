import { redirect } from "next/navigation";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { FormScreen } from "@/components/screens";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { saveLicenseAction } from "../../actions";
import { LicenseForm } from "../../license-form";
import { licenseTypeOptions } from "@/lib/assets/software";

export default async function NewLicensePage() {
  const user = await requireUser();
  if (!can(user, "assets", "edit")) redirect("/forbidden");
  const [software, vendors, contracts, sites, departments] = await Promise.all([
    db.software.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.vendor.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.contract.findMany({ where: { isDeleted: false }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.site.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.department.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return (
    <FormScreen
      title="New licence"
      back="/assets/software"
    >
      <LicenseForm
        action={saveLicenseAction.bind(null, null)}
        software={software.map((s) => ({ value: s.id, label: s.name }))}
        vendors={vendors.map((v) => ({ value: v.id, label: v.name }))}
        contracts={contracts.map((c) => ({ value: c.id, label: c.name }))}
        sites={sites.map((x) => ({ value: x.id, label: x.name }))}
        departments={departments.map((x) => ({ value: x.id, label: x.name }))}
        licenseTypes={await licenseTypeOptions()}
        values={{}}
        hasKey={false}
        canSeeKey={can(user, "admin.assets", "manage")}
        submitLabel="Add licence"
        cancelHref="/assets/software"
        additional={<RecordFieldInputs defs={await recordFieldDefs("LICENSE")} values={{}} />}
      />
    </FormScreen>
  );
}
