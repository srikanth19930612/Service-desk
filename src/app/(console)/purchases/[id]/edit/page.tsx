import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { notFound } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { ButtonLink } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadPurchaseOptions, purchaseKeep } from "@/lib/purchases/options";
import { purchaseWhereFor } from "@/lib/purchases/service";
import { savePurchaseAction } from "../../actions";
import { PurchaseForm } from "../../purchase-form";

export default async function EditPurchasePage({ params }: PageProps<"/purchases/[id]/edit">) {
  const user = await requireUser();
  const { id } = await params;
  const scope = purchaseWhereFor(user, "view");
  const po = scope ? await db.purchaseOrder.findFirst({ where: { AND: [scope, { id }] }, include: { lines: { orderBy: { sortOrder: "asc" } } } }) : null;
  if (!po || (po.status !== "DRAFT" && po.status !== "REJECTED")) notFound();
  // Same rule as saving: the requester with create rights, or someone who may edit this order.
  const editScope = purchaseWhereFor(user, "edit");
  const mayEdit =
    (po.requestedById === user.id && can(user, "purchases", "create")) || (editScope ? (await db.purchaseOrder.count({ where: { AND: [editScope, { id }] } })) > 0 : false);
  if (!mayEdit) notFound();
  const back = `/purchases/${id}`;
  return (
    <FormScreen
      title={`Edit ${po.title}`}
      subtitle={po.status === "REJECTED" ? "Saving returns the order to draft so it can be sent again." : undefined}
      right={
        <ButtonLink href={back} variant="secondary">
          Cancel
        </ButtonLink>
      }
    >
      <PurchaseForm
        action={savePurchaseAction.bind(null, id)}
        options={await loadPurchaseOptions(purchaseKeep(po, po.lines))}
        values={po}
        lines={po.lines}
        submitLabel="Save draft"
        cancelHref={back}
        additional={<RecordFieldInputs defs={await recordFieldDefs("PURCHASE")} values={po.customFields} />}
      />
    </FormScreen>
  );
}
