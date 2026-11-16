// Phase 198: a problem's Add task from template (its Actions), as in the reference.
import { notFound } from "next/navigation";
import { WorkTemplatePicker } from "@/components/work-template-picker";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { recordNumber } from "@/lib/record-number";
import { ownerPathFor } from "@/lib/work/access";

export default async function ProblemTasksFromTemplatePage({ params }: PageProps<"/problems/[number]/tasks/from-template">) {
  const user = await requireUser();
  const number = recordNumber((await params).number);
  const problem = number ? await db.problem.findFirst({ where: { number, isDeleted: false }, select: { id: true, title: true } }) : null;
  // Only for someone who may add its tasks, as its Tasks tab's form decides.
  const path = problem ? await ownerPathFor(user, { kind: "problem", id: problem.id }) : null;
  if (!problem || !path) notFound();
  return <WorkTemplatePicker kind="problem" id={problem.id} title={problem.title} back={`${path}?tab=tasks`} />;
}
