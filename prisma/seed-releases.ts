// Default release configuration. Idempotent: existing rows are kept as edited.
import type { PrismaClient } from "../src/generated/prisma/client";

type StatusSeed = { stage: string; name: string; description: string; color: string; systemKey?: string; notifyRoles?: string[] };

// Our own wording. `<stage>.default` is the status a release gets when it enters that stage.
const RELEASE_STATUSES: StatusSeed[] = [
  { stage: "submission", name: "Proposed", description: "Scope and priority still being agreed", color: "#2563eb", systemKey: "submission.default", notifyRoles: ["manager"] },
  { stage: "submission", name: "Agreed", description: "The release will go ahead", color: "#16a34a", notifyRoles: ["requester", "manager"] },
  { stage: "planning", name: "Planning", description: "Rollout, backout and dates being written", color: "#7c3aed", systemKey: "planning.default", notifyRoles: ["manager"] },
  { stage: "planning", name: "Plan approved", description: "The release manager accepted the plan", color: "#16a34a", notifyRoles: ["engineer", "devHead"] },
  { stage: "development", name: "Building", description: "The release is being built", color: "#7c3aed", systemKey: "development.default", notifyRoles: ["devHead"] },
  { stage: "development", name: "Build ready", description: "Ready for testing", color: "#16a34a", notifyRoles: ["qaManager"] },
  { stage: "testing", name: "Testing", description: "QA is checking the build", color: "#7c3aed", systemKey: "testing.default", notifyRoles: ["qaManager"] },
  { stage: "testing", name: "Tests passed", description: "No blocking defects", color: "#16a34a", notifyRoles: ["manager", "uatOwner"] },
  { stage: "testing", name: "Tests failed", description: "Defects to fix before going on", color: "#dc2626", notifyRoles: ["devHead", "manager"] },
  { stage: "uat", name: "User testing", description: "Users are trying the release", color: "#7c3aed", systemKey: "uat.default", notifyRoles: ["uatOwner"] },
  { stage: "uat", name: "Signed off", description: "Users accepted the release", color: "#16a34a", notifyRoles: ["manager"] },
  { stage: "uat", name: "Not signed off", description: "Users found problems", color: "#dc2626", notifyRoles: ["manager", "devHead"] },
  { stage: "deployment", name: "Deploying", description: "Going live", color: "#7c3aed", systemKey: "deployment.default", notifyRoles: ["engineer"] },
  { stage: "deployment", name: "Deployed", description: "Live in production", color: "#16a34a", notifyRoles: ["manager", "requester"] },
  { stage: "deployment", name: "Deployment failed", description: "Rolled back or stuck", color: "#dc2626", notifyRoles: ["manager", "engineer"] },
  { stage: "training", name: "Training", description: "People are learning the new service", color: "#7c3aed", systemKey: "training.default", notifyRoles: ["manager"] },
  { stage: "training", name: "Training done", description: "Everyone who needs it has been trained", color: "#16a34a", notifyRoles: ["manager"] },
  { stage: "review", name: "Under review", description: "Looking back at the release", color: "#7c3aed", systemKey: "review.default", notifyRoles: ["reviewer"] },
  { stage: "review", name: "Review done", description: "Lessons recorded", color: "#16a34a", notifyRoles: ["manager"] },
  { stage: "closure", name: "Closing", description: "Final checks", color: "#0891b2", systemKey: "closure.default", notifyRoles: ["manager"] },
  { stage: "closure", name: "Completed", description: "Finished successfully", color: "#475569", systemKey: "closure.completed", notifyRoles: ["requester", "manager"] },
  { stage: "closure", name: "Cancelled", description: "Will not ship", color: "#94a3b8", systemKey: "closure.cancelled", notifyRoles: ["requester", "manager"] },
];

export async function seedReleases(db: PrismaClient) {
  for (const [i, s] of RELEASE_STATUSES.entries()) {
    const data = { module: "RELEASE" as const, ...s, sortOrder: i };
    if (s.systemKey) {
      await db.stageStatus.upsert({ where: { module_systemKey: { module: "RELEASE", systemKey: s.systemKey } }, update: { stage: s.stage }, create: data });
    } else {
      await db.stageStatus.upsert({ where: { module_stage_name: { module: "RELEASE", stage: s.stage, name: s.name } }, update: {}, create: data });
    }
  }
  const codes = [
    { name: "Delivered", description: "Shipped as planned" },
    { name: "Delivered late", description: "Shipped after the planned date" },
    { name: "Partly delivered", description: "Some of the scope moved to a later release" },
    { name: "Abandoned", description: "Will not ship" },
  ];
  for (const [i, c] of codes.entries()) await db.releaseClosureCode.upsert({ where: { name: c.name }, update: {}, create: { ...c, sortOrder: i } });
  // Release types, as the reference's defaults; editable under Setup.
  const types = [
    { name: "Major", description: "A large change to a service, with downtime or wide impact", color: "#dc2626" },
    { name: "Minor", description: "A small, low-risk change to a service", color: "#ca8a04" },
    { name: "Standard", description: "A pre-approved, routine release", color: "#65a30d" },
    { name: "Emergency", description: "A release that cannot wait for the usual schedule", color: "#9333ea" },
  ];
  for (const [i, t] of types.entries()) await db.releaseType.upsert({ where: { name: t.name }, update: {}, create: { ...t, sortOrder: i } });
}
