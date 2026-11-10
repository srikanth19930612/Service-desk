import { notFound } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { readRules } from "@/lib/projects/rules";
import { defaultProjectStatusId, projectAccess } from "@/lib/projects/service";
import { saveMilestoneAction } from "../../../milestone-actions";
import { MilestoneForm, milestoneFormLists } from "../milestone-form";

export default async function NewMilestonePage({ params }: PageProps<"/projects/[id]/milestones/new">) {
  const user = await requireUser();
  const { id } = await params;
  const access = await projectAccess(user, id);
  const p = access?.milestones.add ? await db.project.findUnique({ where: { id }, select: { title: true, settings: true } }) : null;
  if (!p || !access) notFound();
  const back = `/projects/${id}`;
  return (
    <FormScreen title={`New milestone in ${p.title}`} back={back}>
      <MilestoneForm
        action={saveMilestoneAction.bind(null, id, null)}
        // Someone who sees only their own milestones adds milestones they own.
        values={{ statusId: await defaultProjectStatusId(), ownerId: access.limit === "milestones" ? user.id : null }}
        lists={await milestoneFormLists(id)}
        effortFromTasks={readRules(p.settings).aggregateEffort}
        submitLabel="Add milestone"
        cancelHref={back}
      />
    </FormScreen>
  );
}
