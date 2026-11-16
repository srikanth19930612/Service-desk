// Phase 198: a release's Add task from template (its Actions), as in the reference.
import { notFound } from "next/navigation";
import { WorkTemplatePicker } from "@/components/work-template-picker";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { recordNumber } from "@/lib/record-number";
import { ownerPathFor } from "@/lib/work/access";

export default async function ReleaseTasksFromTemplatePage({ params }: PageProps<"/releases/[number]/tasks/from-template">) {
  const user = await requireUser();
  const number = recordNumber((await params).number);
  const release = number ? await db.release.findFirst({ where: { number, isDeleted: false }, select: { id: true, title: true } }) : null;
  // Only for someone who may add its tasks, as its Tasks tab's form decides (its stage roles too, and not once completed).
  const path = release ? await ownerPathFor(user, { kind: "release", id: release.id }) : null;
  if (!release || !path) notFound();
  return <WorkTemplatePicker kind="release" id={release.id} title={release.title} back={`${path}?tab=tasks`} />;
}
