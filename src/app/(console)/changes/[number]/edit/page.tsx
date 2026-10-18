import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { loadChangeOptions } from "@/lib/changes/options";
import { changeWhereFor } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { saveChange } from "../../actions";
import { ChangeForm } from "../../change-form";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";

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

  return (
    <div>
      <Link href={`/changes/${number}`} className="text-sm text-indigo-700 hover:underline">
        ← {ref}
      </Link>
      <PageHeader title={`Edit ${ref}`} />
      <ChangeForm
        additional={<RecordFieldInputs defs={await recordFieldDefs("CHANGE")} values={change.customFields} />}
        action={saveChange.bind(null, change.id, null, null)}
        options={options}
        values={change}
        requester={change.requester}
        canAssign={can(user, "changes", "assign")}
        canChangeWorkflow={change.stage === "submission" && can(user, "changes", "approve")}
        submitLabel="Save changes"
      />
    </div>
  );
}
