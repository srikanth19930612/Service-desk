import { notFound } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadProblemOptions } from "@/lib/problems/options";
import { problemWhereFor } from "@/lib/problems/scope";
import { getSetting } from "@/lib/settings";
import { saveProblem } from "../../actions";
import { ProblemForm } from "../../problem-form";
import { linkedCiIds } from "@/components/ci-links";
import { linkedAssetIds } from "@/lib/assets/links";
import { involvedOptions } from "@/lib/involved";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { ModuleFormRules } from "@/components/module-form-rules";
import { recordNumber } from "@/lib/record-number";
import { recordAttachments } from "@/lib/record-attachments";
import { OverwriteBox } from "@/components/action-form";
import { seenMark, SEEN_FIELD } from "@/lib/edit-collisions";

export default async function EditProblemPage({ params }: PageProps<"/problems/[number]/edit">) {
  const user = await requireUser();
  const number = recordNumber((await params).number) ?? 0;
  const scope = problemWhereFor(user, "edit");
  if (!scope || !Number.isInteger(number)) notFound();
  // Phase 274: what this page has seen, taken before the problem is read (a change in between only asks).
  const found = await db.problem.findFirst({ where: { AND: [scope, { number }] }, select: { id: true } });
  if (!found) notFound();
  const seen = await seenMark("Problem", found.id);
  const problem = await db.problem.findFirst({ where: { AND: [scope, { number }] }, include: { reportedBy: { select: { id: true, name: true, email: true } } } });
  if (!problem) notFound();
  const [options, settings] = await Promise.all([loadProblemOptions(), getSetting("itsm")]);
  const ref = `${settings.problemPrefix}${number}`;
  const back = `/problems/${number}`;

  return (
    <FormScreen
      title={`Edit ${ref}`}
      subtitle={problem.title}
      back={back}
    >
      <ProblemForm
        additional={
          <>
            <RecordFieldInputs defs={await recordFieldDefs("PROBLEM")} values={problem.customFields} />
            <ModuleFormRules module="PROBLEM" templateId={problem.templateId} isCreate={false} />
            <input type="hidden" name={SEEN_FIELD} value={seen.toISOString()} />
            <OverwriteBox href={back} />
          </>
        }
        involved={await (async () => {
          const [ciIds, assetIds] = await Promise.all([linkedCiIds("problem", problem.id), linkedAssetIds("problem", problem.id)]);
          return { options: await involvedOptions(user, ciIds, assetIds), assetIds, ciIds, keepsUnseen: true };
        })()}
        action={saveProblem.bind(null, problem.id, null)}
        options={options}
        values={problem}
        dueAt={problem.dueAt}
        reportedBy={problem.reportedBy}
        canAssign={can(user, "problems", "assign")}
        files={await recordAttachments("problem", problem.id)}
        submitLabel="Save changes"
        cancelHref={back}
      />
    </FormScreen>
  );
}
