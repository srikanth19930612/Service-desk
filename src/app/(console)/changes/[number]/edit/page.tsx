import { notFound } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { ButtonLink } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { loadChangeOptions } from "@/lib/changes/options";
import { changeWhereFor } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { saveChange } from "../../actions";
import { ChangeForm } from "../../change-form";
import { linkedCiIds } from "@/components/ci-links";
import { linkedAssetIds } from "@/lib/assets/links";
import { involvedOptions } from "@/lib/involved";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { ModuleFormRules } from "@/components/module-form-rules";

export default async function EditChangePage({ params }: PageProps<"/changes/[number]/edit">) {
  const user = await requireUser();
  const number = Number((await params).number);
  const scope = changeWhereFor(user, "edit");
  if (!scope || !Number.isInteger(number)) notFound();
  const change = await db.change.findFirst({
    where: { AND: [scope, { number, completedAt: null }] },
    include: { requester: { select: { id: true, name: true, email: true } } },
  });
  if (!change) notFound();
  const [options, settings] = await Promise.all([loadChangeOptions(), getSetting("itsm")]);
  const ref = `${settings.changePrefix}${number}`;
  const back = `/changes/${number}`;

  return (
    <FormScreen
      title={`Edit ${ref}`}
      subtitle={change.title}
      right={
        <ButtonLink href={back} variant="secondary">
          Cancel
        </ButtonLink>
      }
    >
      <ChangeForm
        additional={<><RecordFieldInputs defs={await recordFieldDefs("CHANGE")} values={change.customFields} /><ModuleFormRules module="CHANGE" templateId={change.templateId} isCreate={false} /></>}
        involved={{ options: await involvedOptions(user), assetIds: await linkedAssetIds("change", change.id), ciIds: await linkedCiIds("change", change.id) }}
        action={saveChange.bind(null, change.id, null, null)}
        options={options}
        values={change}
        requester={change.requester}
        canAssign={can(user, "changes", "assign")}
        canChangeWorkflow={change.stage === "submission" && can(user, "changes", "approve")}
        submitLabel="Save changes"
        cancelHref={back}
      />
    </FormScreen>
  );
}
