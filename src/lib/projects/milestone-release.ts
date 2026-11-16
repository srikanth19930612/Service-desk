// Phase 184: Detach on a milestone page's Associated release, as in the reference: the release the
// milestone started (linked from the release's own page) is detached by people who may edit the
// milestone, if they may see the release. The release's history and the project's note record it,
// and the people concerned are told, as when the release's page unlinks it. Server only.
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { LIVE_MILESTONE } from "./trash";
import { unlinkReleaseMilestone } from "@/lib/record-links";
import { releaseWhereFor } from "@/lib/releases/scope";
import { ReleaseError } from "@/lib/releases/service";
import { projectAccess, seesMilestone } from "./service";

export async function detachMilestoneRelease(user: CurrentUser, projectId: string, milestoneId: string, releaseId: string): Promise<{ ok: true } | { error: string }> {
  const access = await projectAccess(user, projectId);
  const m = await db.projectMilestone.findFirst({ where: { id: milestoneId, projectId, ...LIVE_MILESTONE }, select: { ownerId: true } });
  const scope = releaseWhereFor(user, "view");
  const release = scope ? await db.release.findFirst({ where: { AND: [scope, { id: releaseId }] }, select: { id: true } }) : null;
  if (!access?.milestones.edit || !m || !seesMilestone(access, user.id, m) || !release) return { error: "You cannot detach this release." };
  try {
    await unlinkReleaseMilestone(release.id, milestoneId, { id: user.id, name: user.name, type: "user" });
  } catch (err) {
    if (err instanceof ReleaseError) return { error: err.message };
    throw err;
  }
  return { ok: true };
}
