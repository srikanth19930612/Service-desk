// Template-driven setup that runs inside the request-creation transaction:
// automatic tasks and the approval plan. No dependency on the request service.
import { holdersFor, type OrgContext } from "@/lib/org-roles";
import type { Prisma, RequestTemplate } from "@/generated/prisma/client";
import { parseApprovalConfig, parseTaskTemplates, resolveApprovers } from "./catalog";
import { recordHistory } from "./history";

type Tx = Prisma.TransactionClient;
const SYSTEM = { id: null, type: "system" as const };

export type ApprovalPlan = {
  /** The template asks for approval. */
  configured: boolean;
  /** Approver ids per stage, in order. */
  stages: string[][];
  /** A configured stage resolved to nobody (e.g. no manager on record): approval must be set up by hand. */
  missing: boolean;
};

export async function planApprovals(
  tx: Tx,
  template: Pick<RequestTemplate, "approvalConfig"> | null,
  requester: { id: string; reportingToId: string | null; departmentId: string | null },
  /** Where the request sits, for approvers named by organisation role. */
  context: OrgContext = { siteId: null, departmentId: requester.departmentId, groupId: null },
): Promise<ApprovalPlan> {
  const config = parseApprovalConfig(template?.approvalConfig);
  if (config.length === 0) return { configured: false, stages: [], missing: false };
  const head = requester.departmentId
    ? (await tx.department.findUnique({ where: { id: requester.departmentId }, select: { headId: true } }))?.headId ?? null
    : null;
  const roleIds = config.flatMap((s) => s.approvers.flatMap((a) => (a.type === "org_role" ? [a.roleId] : [])));
  const orgRoleHolders = await holdersFor(tx, roleIds, context);
  const candidateIds = [
    requester.reportingToId,
    head,
    ...Object.values(orgRoleHolders),
    ...config.flatMap((s) => s.approvers.map((a) => (a.type === "user" ? a.userId : null))),
  ].filter((x): x is string => Boolean(x));
  const active = await tx.user.findMany({ where: { id: { in: candidateIds }, isActive: true }, select: { id: true } });
  const stages = resolveApprovers(config, { id: requester.id, reportingToId: requester.reportingToId, departmentHeadId: head, orgRoleHolders }, new Set(active.map((u) => u.id)));
  // Fail closed: every configured stage must have at least one approver.
  return { configured: true, stages, missing: stages.length < config.length };
}

/** Creates the approval stages for a plan (first stage active). */
export async function createApprovalStages(tx: Tx, requestId: string, stages: string[][]) {
  for (const [i, approvers] of stages.entries()) {
    await tx.approvalStage.create({
      data: { requestId, stage: i + 1, isActive: i === 0, activatedAt: i === 0 ? new Date() : null, approvals: { create: approvers.map((approverId) => ({ approverId })) } },
    });
  }
}

/** Adds the template tasks for a trigger. */
export async function createTemplateTasks(tx: Tx, requestId: string, trigger: "create" | "approval") {
  const request = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: { template: true, tasks: { select: { title: true } } } });
  // Approved again (after its approval restarted): the tasks it already has are not added twice.
  const have = new Set(trigger === "approval" ? request.tasks.map((t) => t.title) : []);
  const tasks = parseTaskTemplates(request.template?.taskTemplates).filter((t) => t.trigger === trigger && !have.has(t.title));
  for (const [i, t] of tasks.entries()) {
    await tx.requestTask.create({
      data: {
        requestId,
        title: t.title,
        description: t.description ?? null,
        groupId: t.groupId || null,
        ownerId: t.ownerId || null,
        sortOrder: i,
      },
    });
  }
  if (tasks.length) await recordHistory(tx, requestId, SYSTEM, "task.created", { title: `${tasks.length} task(s) from the template` });
}
