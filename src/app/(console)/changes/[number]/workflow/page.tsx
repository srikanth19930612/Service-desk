import { notFound } from "next/navigation";
import { ModuleIcon } from "@/components/screens";
import { WorkflowExecution } from "@/components/workflow-execution";
import { requireUser } from "@/lib/auth/session";
import { parseFlow } from "@/lib/changes/flow";
import { flowLines } from "@/lib/changes/flow-lines";
import { changeWhereFor } from "@/lib/changes/scope";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { recordNumber } from "@/lib/record-number";
import { getSetting } from "@/lib/settings";
import { workflowExecution } from "@/lib/workflow-execution";

// Phase 143: the reference's change workflow execution view.
export default async function ChangeWorkflowPage({ params, searchParams }: PageProps<"/changes/[number]/workflow">) {
  const user = await requireUser();
  const number = recordNumber((await params).number) ?? 0;
  const scope = changeWhereFor(user, "view");
  const change = scope
    ? await db.change.findFirst({ where: { AND: [scope, { number }] }, include: { workflow: { select: { name: true, stages: true, flow: true } }, status: { select: { name: true } } } })
    : null;
  if (!change) notFound();
  const highlight = (await searchParams).path === "1";
  const stages = change.workflow.stages.map((key) => ({ key, label: CHANGE_STAGE_LABEL[key] ?? key }));
  const current = { stage: change.stage, status: change.status.name };
  // Phase 404: the workflow's own statuses and steps, when it has them.
  const flow = parseFlow(change.workflow.flow);
  const { stages: withStatuses, path } = await workflowExecution("CHANGE", change.id, stages, current, flow);
  const steps = flow ? await flowLines(flow, change.workflow.stages) : [];
  const base = `/changes/${change.number}/workflow`;
  return (
    <WorkflowExecution
      heading="Change workflow execution"
      workflowName={change.workflow.name}
      icon={<ModuleIcon module="change" />}
      reference={`${(await getSetting("itsm")).changePrefix}${change.number}`}
      title={change.title}
      statusLine={`Status: ${current.status} / ${CHANGE_STAGE_LABEL[current.stage] ?? current.stage}`}
      closeHref={`/changes/${change.number}`}
      toggleHref={highlight ? base : `${base}?path=1`}
      highlight={highlight}
      stages={withStatuses}
      current={current}
      path={path}
      steps={steps}
    />
  );
}
