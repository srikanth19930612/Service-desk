import { notFound } from "next/navigation";
import { ModuleIcon } from "@/components/screens";
import { WorkflowExecution } from "@/components/workflow-execution";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { recordNumber } from "@/lib/record-number";
import { releaseWhereFor } from "@/lib/releases/scope";
import { RELEASE_STAGE_LABEL, RELEASE_STAGES } from "@/lib/releases/stages";
import { getSetting } from "@/lib/settings";
import { workflowExecution } from "@/lib/workflow-execution";

// Phase 143: the reference's release workflow execution view. Every release runs the same
// stages here, so the workflow is the standard one.
export default async function ReleaseWorkflowPage({ params, searchParams }: PageProps<"/releases/[number]/workflow">) {
  const user = await requireUser();
  const number = recordNumber((await params).number) ?? 0;
  const scope = releaseWhereFor(user, "view");
  const release = scope ? await db.release.findFirst({ where: { AND: [scope, { number }] }, include: { status: { select: { name: true } } } }) : null;
  if (!release) notFound();
  const highlight = (await searchParams).path === "1";
  const stages = RELEASE_STAGES.map((s) => ({ key: s.key, label: s.label }));
  const current = { stage: release.stage, status: release.status.name };
  const { stages: withStatuses, path } = await workflowExecution("RELEASE", release.id, stages, current);
  const base = `/releases/${release.number}/workflow`;
  return (
    <WorkflowExecution
      heading="Release workflow execution"
      workflowName="Standard release workflow"
      icon={<ModuleIcon module="release" />}
      reference={`${(await getSetting("itsm")).releasePrefix}${release.number}`}
      title={release.title}
      statusLine={`Status: ${current.status} / ${RELEASE_STAGE_LABEL[current.stage] ?? current.stage}`}
      closeHref={`/releases/${release.number}`}
      toggleHref={highlight ? base : `${base}?path=1`}
      highlight={highlight}
      stages={withStatuses}
      current={current}
      path={path}
    />
  );
}
