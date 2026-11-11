import { redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { requireUser } from "@/lib/auth/session";
import { baselineConfigWhereFor, canManageBaselines } from "@/lib/cmdb/baselines";
import { saveConfigAction } from "../actions";
import { BaselineConfigForm } from "../config-form";
import { configFormOptions } from "../form-options";

export default async function NewBaselineConfigPage() {
  const user = await requireUser();
  if (!baselineConfigWhereFor(user) || !canManageBaselines(user)) redirect("/forbidden");
  return (
    <FormScreen title="New baseline configuration" subtitle="Choose which CIs a baseline captures, so later baselines can be compared with it." back="/cmdb/baselines">
      <BaselineConfigForm action={saveConfigAction.bind(null, null)} values={{}} options={await configFormOptions(user)} submitLabel="Save" cancelHref="/cmdb/baselines" />
    </FormScreen>
  );
}
