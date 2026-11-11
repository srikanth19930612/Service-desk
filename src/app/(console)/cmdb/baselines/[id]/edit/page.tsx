import { notFound, redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { requireUser } from "@/lib/auth/session";
import { baselineConfigWhereFor, canManageBaselines, readConditions } from "@/lib/cmdb/baselines";
import { db } from "@/lib/db";
import { saveConfigAction } from "../../actions";
import { BaselineConfigForm } from "../../config-form";
import { configFormOptions } from "../../form-options";

export default async function EditBaselineConfigPage({ params }: PageProps<"/cmdb/baselines/[id]/edit">) {
  const user = await requireUser();
  const { id } = await params;
  const where = baselineConfigWhereFor(user);
  if (!where || !canManageBaselines(user)) redirect("/forbidden");
  const config = await db.baselineConfiguration.findFirst({ where: { AND: [where, { id }] } });
  if (!config) notFound();
  const conditions = readConditions(config.conditions);
  const options = await configFormOptions(user, {
    types: conditions.map((c) => c.ciTypeId),
    states: conditions.flatMap((c) => (c.stateId ? [c.stateId] : [])),
    sites: conditions.flatMap((c) => (c.siteId ? [c.siteId] : [])),
  });
  return (
    <FormScreen title={`Edit ${config.name}`} subtitle="Baselines already taken keep the CIs they captured." back={`/cmdb/baselines/${id}`}>
      <BaselineConfigForm
        action={saveConfigAction.bind(null, id)}
        values={{ name: config.name, description: config.description, kind: config.kind, conditions, businessViewId: config.businessViewId }}
        options={options}
        submitLabel="Save"
        cancelHref={`/cmdb/baselines/${id}`}
      />
    </FormScreen>
  );
}
