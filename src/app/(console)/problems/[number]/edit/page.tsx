import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadProblemOptions } from "@/lib/problems/options";
import { problemWhereFor } from "@/lib/problems/scope";
import { getSetting } from "@/lib/settings";
import { saveProblem } from "../../actions";
import { ProblemForm } from "../../problem-form";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";

export default async function EditProblemPage({ params }: PageProps<"/problems/[number]/edit">) {
  const user = await requireUser();
  const number = Number((await params).number);
  const scope = problemWhereFor(user, "edit");
  if (!scope || !Number.isInteger(number)) notFound();
  const problem = await db.problem.findFirst({ where: { AND: [scope, { number }] }, include: { reportedBy: { select: { id: true, name: true, email: true } } } });
  if (!problem) notFound();
  const [options, settings] = await Promise.all([loadProblemOptions(), getSetting("itsm")]);
  const ref = `${settings.problemPrefix}${number}`;

  return (
    <div>
      <Link href={`/problems/${number}`} className="text-sm text-indigo-700 hover:underline">
        ← {ref}
      </Link>
      <PageHeader title={`Edit ${ref}`} />
      <ProblemForm
        additional={<RecordFieldInputs defs={await recordFieldDefs("PROBLEM")} values={problem.customFields} />}
        action={saveProblem.bind(null, problem.id, null)}
        options={options}
        values={problem}
        dueAt={problem.dueAt}
        reportedBy={problem.reportedBy}
        canAssign={can(user, "problems", "assign")}
        submitLabel="Save changes"
      />
    </div>
  );
}
