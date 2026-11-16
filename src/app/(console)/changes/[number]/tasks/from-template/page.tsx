// Phase 198: a change's Add task from template (its Actions), as in the reference.
import { notFound } from "next/navigation";
import { WorkTemplatePicker } from "@/components/work-template-picker";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { recordNumber } from "@/lib/record-number";
import { ownerPathFor } from "@/lib/work/access";

export default async function ChangeTasksFromTemplatePage({ params }: PageProps<"/changes/[number]/tasks/from-template">) {
  const user = await requireUser();
  const number = recordNumber((await params).number);
  const change = number ? await db.change.findFirst({ where: { number, isDeleted: false }, select: { id: true, title: true } }) : null;
  // Only for someone who may add its tasks, as its Tasks tab's form decides (its stage roles too, and not once completed).
  const path = change ? await ownerPathFor(user, { kind: "change", id: change.id }) : null;
  if (!change || !path) notFound();
  return <WorkTemplatePicker kind="change" id={change.id} title={change.title} back={`${path}?tab=tasks`} />;
}
