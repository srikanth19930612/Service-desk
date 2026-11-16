// Phase 148: the association counts of a project's side panel, as its Associations tab lists
// them: requests, the change that started it, changes it caused, and the releases it and its
// milestones started (only releases the person may see).
import { db } from "@/lib/db";
import { LIVE_MILESTONE } from "./trash";
import { releaseWhereFor } from "@/lib/releases/scope";
import type { ScopedUser } from "@/lib/requests/scope";

export async function associationCounts(user: ScopedUser, projectId: string) {
  const releases = releaseWhereFor(user, "view");
  const [requests, startedBy, caused, started, milestoneReleases] = await Promise.all([
    db.projectRequest.count({ where: { projectId } }),
    db.projectChange.count({ where: { projectId, kind: "INITIATED" } }),
    db.projectChange.count({ where: { projectId, kind: "CAUSED" } }),
    releases ? db.releaseProjectLink.count({ where: { projectId, release: releases } }) : 0,
    releases ? db.releaseMilestoneLink.count({ where: { milestone: { projectId, ...LIVE_MILESTONE }, release: releases } }) : 0,
  ]);
  return { requests, startedBy, caused, releases: started, milestoneReleases };
}
