import { notFound } from "next/navigation";
import { FormScreen } from "@/components/screens";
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
import { customRoleHolders } from "@/lib/stage-roles";
import { recordNumber } from "@/lib/record-number";
import { recordAttachments } from "@/lib/record-attachments";
import { OverwriteBox } from "@/components/action-form";
import { seenMark, SEEN_FIELD } from "@/lib/edit-collisions";

export default async function EditChangePage({ params }: PageProps<"/changes/[number]/edit">) {
  const user = await requireUser();
  const number = recordNumber((await params).number) ?? 0;
  const scope = changeWhereFor(user, "edit");
  if (!scope || !Number.isInteger(number)) notFound();
  // Phase 274: what this page has seen, taken before the change is read (a change in between only asks).
  const found = await db.change.findFirst({ where: { AND: [scope, { number, completedAt: null }] }, select: { id: true } });
  if (!found) notFound();
  const seen = await seenMark("Change", found.id);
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
      back={back}
    >
      <ChangeForm
        customRoles={await customRoleHolders("CHANGE", change.id)}
        additional={
          <>
            <RecordFieldInputs defs={await recordFieldDefs("CHANGE")} values={change.customFields} />
            <ModuleFormRules module="CHANGE" templateId={change.templateId} isCreate={false} />
            <input type="hidden" name={SEEN_FIELD} value={seen.toISOString()} />
            <OverwriteBox href={back} />
          </>
        }
        involved={await (async () => {
          const [ciIds, assetIds] = await Promise.all([linkedCiIds("change", change.id), linkedAssetIds("change", change.id)]);
          return { options: await involvedOptions(user, ciIds, assetIds), assetIds, ciIds, keepsUnseen: true };
        })()}
        action={saveChange.bind(null, change.id, null, null)}
        options={options}
        values={change}
        requester={change.requester}
        canAssign={can(user, "changes", "assign")}
        canChangeWorkflow={change.stage === "submission" && can(user, "changes", "approve")}
        files={await recordAttachments("change", change.id)}
        submitLabel="Save changes"
        cancelHref={back}
      />
    </FormScreen>
  );
}
