import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { contractFormValues } from "@/lib/operations-templates";
import { appTimeZone } from "@/lib/time";
import { saveContractAction } from "../actions";
import { ContractForm } from "../contract-form";

export default async function NewContractPage({ searchParams }: PageProps<"/contracts/new">) {
  const user = await requireUser();
  if (!can(user, "contracts", "create")) redirect("/forbidden");
  const sp = await searchParams;
  const [types, vendors, techs, templates] = await Promise.all([
    db.contractType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.vendor.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.contractTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  const template = typeof sp.template === "string" ? templates.find((t) => t.id === sp.template) : undefined;
  const opt = (r: { id: string; name: string }[]) => r.map((x) => ({ value: x.id, label: x.name }));
  return (
    <FormScreen
      title="New contract"
      back="/contracts"
      template={{
        options: templates.map((t) => ({ id: t.id, name: t.name })),
        current: template?.id,
        noneLabel: "— No template —",
        hint: template ? [template.description, template.durationMonths ? `Starts today and runs ${template.durationMonths} month(s); change the dates as needed.` : null].filter(Boolean).join(" ") || undefined : undefined,
      }}
    >
      <ContractForm
        parents={(await db.contract.findMany({ where: { isDeleted: false }, orderBy: { name: "asc" }, select: { id: true, name: true } })).filter((x) => x.id !== null).map((x) => ({ value: x.id, label: x.name }))}
        sites={(await db.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })).map((x) => ({ value: x.id, label: x.name }))}
        siteIds={[]}
        key={template?.id ?? "blank"}
        action={saveContractAction.bind(null, null)}
        types={opt(types)}
        vendors={opt(vendors)}
        technicians={opt(techs)}
        values={template ? contractFormValues(template, appTimeZone()) : {}}
        owner={{ id: user.id, name: user.name, email: user.email }}
        submitLabel="Add contract"
        draftButton
        cancelHref="/contracts"
        additional={<RecordFieldInputs defs={await recordFieldDefs("CONTRACT")} values={{}} />}
      />
    </FormScreen>
  );
}
