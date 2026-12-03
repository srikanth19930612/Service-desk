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
import { OverwriteBox } from "@/components/action-form";
import { seenMark, SEEN_FIELD } from "@/lib/edit-collisions";

export default async function EditReleasePage({ params }: PageProps<"/releases/[number]/edit">) {
  const user = await requireUser();
  const number = recordNumber((await params).number) ?? 0;
  const scope = releaseWhereFor(user, "edit");
  if (!scope || !Number.isInteger(number)) notFound();
  // Phase 274: what this page has seen, taken before the release is read (a change in between only asks).
  const found = await db.release.findFirst({ where: { AND: [scope, { number, completedAt: null }] }, select: { id: true } });
  if (!found) notFound();
  const seen = await seenMark("Release", found.id);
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
        additional={
          <>
            <RecordFieldInputs defs={await recordFieldDefs("RELEASE")} values={release.customFields} />
            <ModuleFormRules module="RELEASE" templateId={release.templateId} isCreate={false} />
            <input type="hidden" name={SEEN_FIELD} value={seen.toISOString()} />
            <OverwriteBox href={back} />
          </>
        }
        involved={await (async () => {
          const [ciIds, assetIds] = await Promise.all([linkedCiIds("release", release.id), linkedAssetIds("release", release.id)]);
          return { options: await involvedOptions(user, ciIds, assetIds), assetIds, ciIds, keepsUnseen: true };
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
