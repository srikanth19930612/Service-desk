// Default change management configuration. Idempotent: existing rows are kept as edited.
import type { PrismaClient } from "../src/generated/prisma/client";

type StatusSeed = { stage: string; name: string; description: string; color: string; systemKey?: string; isSystem?: boolean; notifyRoles?: string[] };

// Our own wording. `<stage>.default` is the status a change gets when it enters that stage.
const CHANGE_STATUSES: StatusSeed[] = [
  { stage: "submission", name: "Requested", description: "Waiting for someone to look at the request", color: "#2563eb", systemKey: "submission.default", notifyRoles: ["manager"] },
  { stage: "submission", name: "Accepted", description: "Worth doing; planning can start", color: "#16a34a", notifyRoles: ["requester", "manager"] },
  { stage: "submission", name: "Needs more information", description: "Back with the requester for details", color: "#d97706", notifyRoles: ["requester"] },
  { stage: "submission", name: "Declined", description: "Will not go ahead in this form", color: "#dc2626", notifyRoles: ["requester", "manager"] },
  { stage: "planning", name: "Planning", description: "Plans, schedule and impact are being written", color: "#7c3aed", systemKey: "planning.default", notifyRoles: ["owner"] },
  { stage: "planning", name: "Plan ready for review", description: "The plan is complete and waiting for the manager", color: "#0891b2", notifyRoles: ["manager"] },
  { stage: "planning", name: "Plan needs rework", description: "The manager asked for changes to the plan", color: "#d97706", notifyRoles: ["owner"] },
  { stage: "cab", name: "Waiting for CAB", description: "The CAB is deciding", color: "#d97706", systemKey: "cab.pending", isSystem: true, notifyRoles: ["cab", "owner", "manager"] },
  { stage: "cab", name: "CAB approved", description: "The CAB said yes", color: "#16a34a", systemKey: "cab.approved", isSystem: true, notifyRoles: ["owner", "manager"] },
  { stage: "cab", name: "CAB rejected", description: "The CAB said no; rework or cancel", color: "#dc2626", systemKey: "cab.rejected", isSystem: true, notifyRoles: ["owner", "manager", "requester"] },
  { stage: "implementation", name: "Implementing", description: "The work is under way", color: "#7c3aed", systemKey: "implementation.default", notifyRoles: ["implementer"] },
  { stage: "implementation", name: "Paused", description: "Stopped for now; see the comment", color: "#d97706", notifyRoles: ["owner", "manager"] },
  { stage: "implementation", name: "Implemented", description: "The work is finished", color: "#16a34a", notifyRoles: ["owner", "manager"] },
  { stage: "implementation", name: "Rolled back", description: "The backout plan was used", color: "#dc2626", notifyRoles: ["owner", "manager"] },
  { stage: "uat", name: "Testing", description: "Users are checking the result", color: "#7c3aed", systemKey: "uat.default", notifyRoles: ["uatOwner"] },
  { stage: "uat", name: "Waiting for sign-off", description: "Testing is done; waiting for acceptance", color: "#0891b2", notifyRoles: ["uatOwner", "owner"] },
  { stage: "uat", name: "Accepted by users", description: "Users signed off", color: "#16a34a", notifyRoles: ["owner", "manager"] },
  { stage: "uat", name: "Not accepted", description: "Users found problems", color: "#dc2626", notifyRoles: ["owner", "manager"] },
  { stage: "release", name: "Deploying", description: "Going live", color: "#7c3aed", systemKey: "release.default", notifyRoles: ["owner"] },
  { stage: "release", name: "Live", description: "Deployed to production", color: "#16a34a", notifyRoles: ["owner", "manager", "requester"] },
  { stage: "release", name: "Deployment failed", description: "Going live did not work", color: "#dc2626", notifyRoles: ["owner", "manager"] },
  { stage: "review", name: "Under review", description: "Looking back at how it went", color: "#7c3aed", systemKey: "review.default", notifyRoles: ["reviewer"] },
  { stage: "review", name: "Review done", description: "Lessons recorded", color: "#16a34a", notifyRoles: ["owner", "manager"] },
  { stage: "close", name: "Closing", description: "Final checks before closing", color: "#0891b2", systemKey: "close.default", notifyRoles: ["manager"] },
  { stage: "close", name: "Completed", description: "Finished successfully", color: "#475569", systemKey: "close.completed", notifyRoles: ["requester", "owner", "manager"] },
  { stage: "close", name: "Cancelled", description: "Will not happen", color: "#94a3b8", systemKey: "close.cancelled", notifyRoles: ["requester", "owner", "manager"] },
];

const WORKFLOWS = [
  { name: "Normal change", kind: "GENERAL" as const, description: "Every stage, with CAB approval", stages: ["submission", "planning", "cab", "implementation", "uat", "release", "review", "close"] },
  { name: "Emergency change", kind: "EMERGENCY" as const, description: "Fast path for urgent fixes; CAB still decides", stages: ["submission", "cab", "implementation", "review", "close"] },
  { name: "Standard change", kind: "STANDARD" as const, description: "Pre-approved routine work; no CAB", stages: ["submission", "implementation", "close"] },
];

type Named = { name: string; description?: string; color?: string };
type NamedDelegate = { upsert: (args: { where: { name: string }; update: object; create: object }) => Promise<unknown> };

async function upsertNamed(delegate: unknown, rows: Named[]) {
  for (const [i, r] of rows.entries()) await (delegate as NamedDelegate).upsert({ where: { name: r.name }, update: {}, create: { ...r, sortOrder: i } });
}

export async function seedChanges(db: PrismaClient, adminId: string | null) {
  for (const [i, s] of CHANGE_STATUSES.entries()) {
    const data = { module: "CHANGE" as const, ...s, sortOrder: i };
    if (s.systemKey) {
      // System statuses must always exist; keep any renames an admin made.
      await db.stageStatus.upsert({ where: { module_systemKey: { module: "CHANGE", systemKey: s.systemKey } }, update: { stage: s.stage, isSystem: s.isSystem ?? false }, create: data });
    } else {
      await db.stageStatus.upsert({ where: { module_stage_name: { module: "CHANGE", stage: s.stage, name: s.name } }, update: {}, create: data });
    }
  }
  const workflows: Record<string, string> = {};
  for (const w of WORKFLOWS) {
    workflows[w.kind] = (await db.changeWorkflow.upsert({ where: { name: w.name }, update: {}, create: w })).id;
  }
  const types = [
    // Type defaults always include CAB; pre-approved work uses a standard change template.
    { name: "Standard", description: "Routine and low risk; start it from a standard change template to skip CAB", color: "#65a30d", workflowId: workflows.GENERAL },
    { name: "Minor", description: "Small impact; the change manager can approve", color: "#ca8a04", workflowId: workflows.GENERAL },
    { name: "Major", description: "Wide impact or big effort; needs the CAB", color: "#dc2626", workflowId: workflows.GENERAL },
    { name: "Emergency", description: "Must happen now to stop or prevent an outage", color: "#9333ea", workflowId: workflows.EMERGENCY, isEmergency: true },
  ];
  for (const [i, t] of types.entries()) await db.changeType.upsert({ where: { name: t.name }, update: {}, create: { ...t, sortOrder: i } });
  // Downtime types: the kind of outage a change causes.
  for (const [i, d] of [
    { name: "No downtime", description: "Users notice nothing" },
    { name: "Partial", description: "Some users or some functions are unavailable" },
    { name: "Full outage", description: "The service is down for everyone while the work is done" },
    { name: "Maintenance window", description: "Downtime inside an agreed maintenance window" },
  ].entries()) {
    await db.downtimeType.upsert({ where: { name: d.name }, update: {}, create: { ...d, sortOrder: i } });
  }
  // A sample standard change: pre-approved, so it uses the workflow without CAB evaluation.
  const standardType = await db.changeType.findUnique({ where: { name: "Standard" } });
  await db.changeTemplate.upsert({
    where: { name: "Restart a service (standard change)" },
    update: {},
    create: {
      name: "Restart a service (standard change)",
      description: "Routine restart of a single service during working hours.",
      preApproved: true,
      workflowId: workflows.STANDARD,
      changeTypeId: standardType?.id ?? null,
      defaults: {
        title: "Restart a service",
        rolloutPlan: "Tell the users of the service, restart it, and check it answers again.",
        backoutPlan: "If it does not come back, restore the previous configuration and restart again.",
      },
      tasks: [
        { stage: "implementation", title: "Restart the service" },
        { stage: "implementation", title: "Check the service answers and tell the users" },
      ],
    },
  });
  await upsertNamed(db.changeRisk, [
    { name: "Low", description: "Unlikely to cause trouble; easy to undo", color: "#16a34a" },
    { name: "Medium", description: "Some chance of disruption", color: "#d97706" },
    { name: "High", description: "Could cause an outage; plan the backout carefully", color: "#dc2626" },
  ]);
  await upsertNamed(db.changeReason, [
    { name: "Fix a fault", description: "Removes the cause of incidents or a problem" },
    { name: "Security", description: "Patches or hardening" },
    { name: "New capability", description: "Something the business asked for" },
    { name: "Upgrade", description: "Keeps software or hardware supported" },
    { name: "Compliance", description: "Required by policy, audit or law" },
  ]);
  await upsertNamed(db.changeClosureCode, [
    { name: "Successful", description: "Went as planned" },
    { name: "Successful with issues", description: "Done, but with side effects to follow up" },
    { name: "Rolled back", description: "The backout plan was used" },
    { name: "Withdrawn", description: "Not needed any more" },
  ]);
  const cab = await db.cab.upsert({ where: { name: "Change advisory board" }, update: {}, create: { name: "Change advisory board", description: "Approves normal and emergency changes" } });
  if (adminId && (await db.cabMember.count({ where: { cabId: cab.id } })) === 0) {
    await db.cabMember.create({ data: { cabId: cab.id, userId: adminId } });
  }
}
