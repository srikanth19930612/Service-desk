import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { StartFromTemplate } from "@/components/start-from-template";
import { ButtonLink } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { purchaseTemplateDefaults, purchaseTemplateLines } from "@/lib/operations-templates";
import { purchaseDefaultValues } from "@/lib/purchases/options";
import { loadPurchaseOptions } from "@/lib/purchases/options";
import { savePurchaseAction } from "../actions";
import { PurchaseForm } from "../purchase-form";

export default async function NewPurchasePage({ searchParams }: PageProps<"/purchases/new">) {
  const user = await requireUser();
  if (!can(user, "purchases", "create")) redirect("/forbidden");
  const sp = await searchParams;
  const [options, templates] = await Promise.all([
    loadPurchaseOptions(),
    db.purchaseTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  const template = typeof sp.template === "string" ? templates.find((t) => t.id === sp.template) : undefined;
  const lines = template ? purchaseTemplateLines(template.lines) : [];
  return (
    <FormScreen
      title="New purchase order"
      subtitle="Saved as a draft; send it for approval from the order page."
      right={
        <ButtonLink href="/purchases" variant="secondary">
          Cancel
        </ButtonLink>
      }
    >
      <StartFromTemplate templates={templates} current={template} note={template ? `${lines.length} line(s) filled in; change them as needed.` : undefined} className="mb-5 max-w-3xl p-4" />
      <PurchaseForm
        key={template?.id ?? "blank"}
        action={savePurchaseAction.bind(null, null)}
        options={options}
        values={{ ...(await purchaseDefaultValues()), ...(template ? purchaseTemplateDefaults(template.defaults) : {}) }}
        lines={lines}
        submitLabel="Save draft"
        cancelHref="/purchases"
        additional={<RecordFieldInputs defs={await recordFieldDefs("PURCHASE")} values={{}} />}
      />
    </FormScreen>
  );
}
