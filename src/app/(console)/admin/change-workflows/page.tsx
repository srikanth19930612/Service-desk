import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { db } from "@/lib/db";

const KIND_LABEL = { GENERAL: "Normal", EMERGENCY: "Emergency", STANDARD: "Standard (pre-approved)" } as const;

export default async function ChangeWorkflowsPage() {
  await requireAdmin("admin.helpdesk");
  const workflows = await db.changeWorkflow.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { changes: true } } } });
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
    </div>
  );
}
