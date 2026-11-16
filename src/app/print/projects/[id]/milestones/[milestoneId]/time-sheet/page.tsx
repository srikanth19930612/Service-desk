// A milestone's time sheet laid out for paper (the reference's "Export as PDF"): the time logged
// on the milestone's tasks this person may see, as its Time sheet tab shows it.
import { notFound, redirect } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { TimeSheetSummary } from "@/components/work-tabs";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { projectAccess, projectRef, seesMilestone, seesTask } from "@/lib/projects/service";
import { LIVE_MILESTONE, LIVE_TASK } from "@/lib/projects/trash";
import { formatDateTime } from "@/lib/time";

export default async function PrintMilestoneTimeSheetPage({ params }: PageProps<"/print/projects/[id]/milestones/[milestoneId]/time-sheet">) {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") redirect("/portal");
  const { id, milestoneId } = await params;
  const access = await projectAccess(user, id);
  const m = access
    ? await db.projectMilestone.findFirst({
        where: { id: milestoneId, projectId: id, ...LIVE_MILESTONE },
        include: { project: { select: { number: true, title: true } }, tasks: { where: LIVE_TASK, select: { id: true, ownerId: true } } },
      })
    : null;
  if (!m || !access || !seesMilestone(access, user.id, m)) notFound();
  const tasks = m.tasks.filter((t) => seesTask(access, user.id, { ...t, milestone: { ownerId: m.ownerId } }));
  return (
    <main className="mx-auto max-w-3xl bg-white p-6 text-sm text-slate-900 print:p-0">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">
            {await projectRef(m.project.number)} · {m.project.title} · {m.title}
          </p>
          <h1 className="text-xl font-semibold">Time sheet</h1>
          <p className="text-xs text-slate-500">As of {formatDateTime(new Date())}</p>
        </div>
        <PrintButton />
      </div>
      <TimeSheetSummary where={{ projectTaskId: { in: tasks.map((t) => t.id) } }} />
    </main>
  );
}
