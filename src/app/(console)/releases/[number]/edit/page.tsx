import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadReleaseOptions } from "@/lib/releases/options";
import { releaseWhereFor } from "@/lib/releases/scope";
import { getSetting } from "@/lib/settings";
import { saveRelease } from "../../actions";
import { ReleaseForm } from "../../release-form";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";

export default async function EditReleasePage({ params }: PageProps<"/releases/[number]/edit">) {
  const user = await requireUser();
  const number = Number((await params).number);
  const scope = releaseWhereFor(user, "edit");
  if (!scope || !Number.isInteger(number)) notFound();
  const release = await db.release.findFirst({ where: { AND: [scope, { number, completedAt: null }] }, include: { requester: { select: { id: true, name: true, email: true } } } });
  if (!release) notFound();
  const [options, settings] = await Promise.all([loadReleaseOptions(), getSetting("itsm")]);
  const ref = `${settings.releasePrefix}${number}`;
  return (
    <div>
      <Link href={`/releases/${number}`} className="text-sm text-indigo-700 hover:underline">
        ← {ref}
      </Link>
      <PageHeader title={`Edit ${ref}`} />
      <ReleaseForm
        additional={<RecordFieldInputs defs={await recordFieldDefs("RELEASE")} values={release.customFields} />}
        action={saveRelease.bind(null, release.id, null)}
        options={options}
        values={release}
        requester={release.requester}
        canAssign={can(user, "releases", "assign")}
        submitLabel="Save changes"
      />
    </div>
  );
}
