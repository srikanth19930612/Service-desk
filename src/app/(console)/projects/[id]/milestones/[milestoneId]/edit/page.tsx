import { notFound } from "next/navigation";
import { OverwriteBox } from "@/components/action-form";
import { FormScreen } from "@/components/screens";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { seenMark, SEEN_FIELD } from "@/lib/edit-collisions";
import { LIVE_MILESTONE } from "@/lib/projects/trash";
import { readRules } from "@/lib/projects/rules";
import { projectAccess, seesMilestone } from "@/lib/projects/service";
import { recordAttachments } from "@/lib/record-attachments";
import { saveMilestoneAction } from "../../../../milestone-actions";
import { MilestoneForm, milestoneFormLists } from "../../milestone-form";

export default async function EditMilestonePage({ params }: PageProps<"/projects/[id]/milestones/[milestoneId]/edit">) {
  const user = await requireUser();
  const { id, milestoneId } = await params;
  const access = await projectAccess(user, id);
  // Phase 276: what this page has seen, taken before the milestone is read (a change in between only asks).
  const seen = await seenMark("ProjectMilestone", milestoneId);
  const m = access?.milestones.edit ? await db.projectMilestone.findFirst({ where: { id: milestoneId, projectId: id, ...LIVE_MILESTONE }, include: { project: { select: { settings: true } } } }) : null;
  if (!m || !access || !seesMilestone(access, user.id, m)) notFound();
  const back = `/projects/${id}/milestones/${m.id}`;
  return (
    <FormScreen title={`Edit ${m.title}`} back={back}>
      <MilestoneForm action={saveMilestoneAction.bind(null, id, m.id)} values={m} lists={await milestoneFormLists(id, m.statusId)}
        effortFromTasks={readRules(m.project.settings).aggregateEffort}
        files={await recordAttachments("milestone", m.id)}
        submitLabel="Save changes"
        cancelHref={back}
        additional={
          <>
            <input type="hidden" name={SEEN_FIELD} value={seen.toISOString()} />
            <OverwriteBox href={back} />
          </>
        }
      />
    </FormScreen>
  );
}
