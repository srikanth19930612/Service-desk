import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Badge, ButtonLink, Card, Field, PageHeader, Select, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { STANDARD_FLOW_NAME } from "@/lib/changes/standard-flow";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { addStandardFlow } from "../change-admin/actions";

const KIND_LABEL = { GENERAL: "Normal", EMERGENCY: "Emergency", STANDARD: "Standard (pre-approved)" } as const;

export default async function ChangeWorkflowsPage() {
  await requireAdmin("admin.helpdesk");
  const [workflows, types] = await Promise.all([
    db.changeWorkflow.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { changes: true } } } }),
    db.changeType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  // Phase 404: offered until a workflow of that name is there.
  const offerStandard = !workflows.some((w) => w.name === STANDARD_FLOW_NAME);
  return (
    <div>
      <PageHeader
        title="Change workflows"
        description="The stages a change goes through. Leave out CAB evaluation for pre-approved standard changes."
        actions={<ButtonLink href="/admin/change-workflows/new">New workflow</ButtonLink>}
      />
      <Table head={["Name", "Kind", "Stages", "Changes", "Active"]}>
        {workflows.map((w) => (
          <tr key={w.id}>
            <Td>
              <Link href={`/admin/change-workflows/${w.id}`} className="font-medium text-indigo-700 hover:underline">
                {w.name}
              </Link>
              {w.description ? <div className="text-xs text-slate-500">{w.description}</div> : null}
            </Td>
            <Td>{KIND_LABEL[w.kind]}</Td>
            <Td className="text-xs">{w.stages.map((s) => CHANGE_STAGE_LABEL[s] ?? s).join(" → ")}</Td>
            <Td className="tabular-nums">{w._count.changes}</Td>
            <Td>{w.isActive ? <Badge color="#16a34a">Active</Badge> : <Badge>Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
      {offerStandard ? (
        <Card className="mt-6 max-w-3xl p-5">
          <h2 className="font-semibold text-slate-900">{STANDARD_FLOW_NAME} workflow</h2>
          <p className="mt-1 text-sm text-slate-600">
            A workflow that moves by its statuses. A new change goes to Planning. Submitted for Review asks the line manager: approved, the CAB is asked; rejected, the change is cancelled. When the CAB approves,
            Implementation starts. Completed leads to the review, Back Out to a failed review. A completed review completes the change; a failed one is cancelled once someone confirms.
          </p>
          <p className="mt-1 text-sm text-slate-600">It brings its own statuses, which only changes on this workflow are offered. Nothing else changes.</p>
          <ActionForm action={addStandardFlow} submitLabel="Add the workflow" className="mt-3 max-w-md space-y-3">
            <Field label="Use it for changes of type" name="changeTypeId" hint="New changes of this type then follow it. Change it later under Change types.">
              <Select name="changeTypeId" placeholder="No change type yet" options={types.map((t) => ({ value: t.id, label: t.name }))} defaultValue={types.find((t) => t.name.toLowerCase() === "standard")?.id ?? ""} />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
