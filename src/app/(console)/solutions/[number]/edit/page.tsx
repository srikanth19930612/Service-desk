import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { canEditSolution, solutionRef } from "@/lib/solutions/service";
import { loadTopicTree } from "@/lib/solutions/topics";
import { saveSolution } from "../../actions";
import { SolutionForm } from "../../solution-form";

export default async function EditSolutionPage({ params }: PageProps<"/solutions/[number]/edit">) {
  const user = await requireUser();
  if (!can(user, "solutions", "view")) redirect("/forbidden");
  const number = Number((await params).number);
  const solution = Number.isInteger(number) ? await db.solution.findUnique({ where: { number } }) : null;
  if (!solution || solution.isDeleted) notFound();
  if (!canEditSolution(user.id, can(user, "solutions", "edit"), solution)) redirect("/forbidden");
  const [topics, settings] = await Promise.all([loadTopicTree(), getSetting("solutions")]);
  const direct = !settings.requireApproval || can(user, "solutions", "approve");

  return (
    <div>
      <Link href={`/solutions/${number}`} className="text-sm text-indigo-700 hover:underline">
        ← {solutionRef(number)}
      </Link>
      <PageHeader
        title={`Edit ${solutionRef(number)}`}
        description={
          solution.status === "APPROVED" && !direct ? "This article is published. Saving changes sends it for approval again." : undefined
        }
      />
      <SolutionForm
        action={saveSolution.bind(null, solution.id, null)}
        topics={topics}
        values={solution}
        showFiles={false}
        submitLabel={direct ? "Save and publish" : "Save and submit for approval"}
      />
    </div>
  );
}
