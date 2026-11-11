import { notFound, redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { requireUser } from "@/lib/auth/session";
import { businessViewWhereFor, canManageViews } from "@/lib/cmdb/business-views";
import { db } from "@/lib/db";
import { updateBusinessViewAction } from "../../actions";
import { BusinessViewForm } from "../../view-form";

export default async function EditBusinessViewPage({ params }: PageProps<"/cmdb/business-views/[id]/edit">) {
  const user = await requireUser();
  const { id } = await params;
  const where = businessViewWhereFor(user);
  const view = where ? await db.businessView.findFirst({ where: { AND: [where, { id }] }, include: { baseCi: { select: { id: true, name: true, ciType: { select: { name: true } } } } } }) : null;
  if (!view) notFound();
  if (!canManageViews(user)) redirect("/forbidden");
  return (
    <FormScreen title={`Edit ${view.name}`} back={`/cmdb/business-views/${id}`}>
      <BusinessViewForm
        action={updateBusinessViewAction.bind(null, id)}
        values={{ name: view.name, description: view.description }}
        base={{ fixed: true, ci: { id: view.baseCi.id, name: view.baseCi.name, type: view.baseCi.ciType.name } }}
        submitLabel="Save"
        cancelHref={`/cmdb/business-views/${id}`}
      />
    </FormScreen>
  );
}
