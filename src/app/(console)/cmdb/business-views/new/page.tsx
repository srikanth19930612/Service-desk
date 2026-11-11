import { redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { requireUser } from "@/lib/auth/session";
import { canManageViews } from "@/lib/cmdb/business-views";
import { ciWhereFor } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import { createBusinessViewAction } from "../actions";
import { BusinessViewForm } from "../view-form";

export default async function NewBusinessViewPage({ searchParams }: PageProps<"/cmdb/business-views/new">) {
  const user = await requireUser();
  const scope = ciWhereFor(user, "view");
  if (!scope || !canManageViews(user)) redirect("/forbidden");
  // "New business view" on a CI's page starts from that CI.
  const asked = (await searchParams).ci;
  const ci = typeof asked === "string" ? await db.ci.findFirst({ where: { AND: [scope, { id: asked }] }, select: { id: true, name: true, ciType: { select: { name: true } } } }) : null;
  return (
    <FormScreen title="New business view" subtitle="Draw the CIs around one CI, such as everything a service depends on." back="/cmdb/business-views">
      <BusinessViewForm
        action={createBusinessViewAction}
        values={{}}
        base={{ fixed: false, ci: ci ? { id: ci.id, name: ci.name, type: ci.ciType.name } : null }}
        submitLabel="Next"
        cancelHref="/cmdb/business-views"
      />
    </FormScreen>
  );
}
