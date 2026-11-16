import { notFound } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadReleaseOptions } from "@/lib/releases/options";
import { releaseWhereFor } from "@/lib/releases/scope";
import { getSetting } from "@/lib/settings";
import { saveRelease } from "../../actions";
import { ReleaseForm } from "../../release-form";
import { linkedCiIds } from "@/components/ci-links";
import { linkedAssetIds } from "@/lib/assets/links";
import { involvedOptions } from "@/lib/involved";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { ModuleFormRules } from "@/components/module-form-rules";
import { customRoleHolders } from "@/lib/stage-roles";
import { recordNumber } from "@/lib/record-number";
import { recordAttachments } from "@/lib/record-attachments";

export default async function EditReleasePage({ params }: PageProps<"/releases/[number]/edit">) {
  const user = await requireUser();
  const number = recordNumber((await params).number) ?? 0;
  const scope = releaseWhereFor(user, "edit");
  if (!scope || !Number.isInteger(number)) notFound();
  const release = await db.release.findFirst({ where: { AND: [scope, { number, completedAt: null }] }, include: { requester: { select: { id: true, name: true, email: true } } } });
  if (!release) notFound();
  const [options, settings] = await Promise.all([loadReleaseOptions(), getSetting("itsm")]);
  const ref = `${settings.releasePrefix}${number}`;
  const back = `/releases/${number}`;
  return (
    <FormScreen
      title={`Edit ${ref}`}
      subtitle={release.title}
      back={back}
    >
      <ReleaseForm
        customRoles={await customRoleHolders("RELEASE", release.id)}
        additional={<><RecordFieldInputs defs={await recordFieldDefs("RELEASE")} values={release.customFields} /><ModuleFormRules module="RELEASE" templateId={release.templateId} isCreate={false} /></>}
        involved={await (async () => {
          const ciIds = await linkedCiIds("release", release.id);
          return { options: await involvedOptions(user, ciIds), assetIds: await linkedAssetIds("release", release.id), ciIds };
        })()}
        action={saveRelease.bind(null, release.id, null)}
        options={options}
        values={release}
        requester={release.requester}
        canAssign={can(user, "releases", "assign")}
        files={await recordAttachments("release", release.id)}
        submitLabel="Save changes"
        cancelHref={back}
      />
    </FormScreen>
  );
}
