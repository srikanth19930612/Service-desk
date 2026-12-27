// Phase 146: the reference's Project Feeds, the latest happenings across the projects a person
// can see (from the projects' and milestones' history). Where a person's project role shows them
// only some milestones or tasks, entries about milestones and tasks of that project are left
// out, so the feed tells no more than the project does.
import { db } from "@/lib/db";
import { requestRefs } from "@/lib/requests/refs";
import type { ScopedUser } from "@/lib/requests/scope";
import { formatDuration } from "@/lib/time";
import { projectAccess, projectWhereFor } from "./service";
import { LIVE_MILESTONE } from "./trash";

/** What each history entry of a project says (the project's History tab uses it too). */
export const PROJECT_HISTORY_LABELS: Record<string, string> = {
  "project.created": "Project created",
  "project.updated": "Updated",
  "project.member_set": "Member added or changed",
  "project.member_removed": "Member removed",
  "project.member_status": "Member status changed",
  "project.milestone_added": "Milestone added",
  "project.milestone_done": "Milestone reached",
  "project.milestone_reopened": "Milestone reopened",
  "project.milestone_owner": "Milestone owner changed",
  "project.milestone_updated": "Milestone updated",
  "project.milestone_deleted": "Milestone deleted",
  // Phase 190: the trash of milestones.
  "project.milestone_trashed": "Milestone moved to the trash",
  "project.milestone_restored": "Milestone restored from the trash",
  "project.milestone_purged": "Milestone deleted for good",
  "project.linked": "Associated",
  "project.unlinked": "Association removed",
  "project.task_added": "Task added",
  "project.task_updated": "Task updated",
  "project.release_linked": "Release linked",
  "project.release_unlinked": "Release unlinked",
  "project.milestone_release_linked": "Milestone linked to a release",
  "project.milestone_release_unlinked": "Milestone unlinked from a release",
  "project.task_deleted": "Task deleted",
  "project.settings": "Settings changed",
  "project.deleted": "Deleted",
  "project.restored": "Restored from the trash",
  // Phase 189: the row outlives the project (Setup's audit log shows it).
  "project.purged": "Deleted for good",
  "attachment.added": "File attached",
  "attachment.removed": "Attachment removed",
  // Phase 319: the project's notes, in its history and the feeds.
  "note.added": "Note added",
  "note.edited": "Note edited",
  "note.deleted": "Note deleted",
};
const FEED_LABELS: Record<string, string> = {
  ...PROJECT_HISTORY_LABELS,
  "project.updated": "Project updated",
  "project.deleted": "Project deleted",
  "project.restored": "Project restored",
  "milestone.created": "Milestone created",
  "milestone.updated": "Milestone updated",
  "worklog.added": "Time logged",
};
/** "project.member_set" → "Member set", for an entry with no label of its own. */
const fallback = (action: string) => {
  const words = action.split(".").pop()!.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const aboutParts = (action: string, entityType: string) => entityType === "ProjectMilestone" || /milestone|task/.test(action);

export type FeedEntry = {
  id: string;
  title: string;
  detail: string | null;
  project: { id: string; number: number; title: string };
  milestone: { id: string; title: string } | null;
  by: string;
  at: Date;
  deleted: boolean;
};

/** The latest entries, newest first; `q` narrows to projects whose title or number matches. */
export async function projectFeeds(user: ScopedUser, opts: { q?: string; take?: number } = {}): Promise<FeedEntry[]> {
  const scope = projectWhereFor(user, "view");
  if (!scope) return [];
  const take = opts.take ?? 50;
  const q = opts.q?.trim().slice(0, 100) ?? "";
  const asNumber = /^\D*(\d+)$/.exec(q)?.[1];
  const projects = await db.project.findMany({
    where: { AND: [scope, q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, ...(asNumber ? [{ number: Number(asNumber) }] : [])] } : {}] },
    select: { id: true, number: true, title: true },
    orderBy: { updatedAt: "desc" },
    take: 5000,
  });
  if (!projects.length) return [];
  const byId = new Map(projects.map((p) => [p.id, p]));
  // Phase 190: a trashed milestone's own history stays out (its page is gone); the project's entries say it went.
  const milestones = await db.projectMilestone.findMany({ where: { projectId: { in: projects.map((p) => p.id) }, ...LIVE_MILESTONE }, select: { id: true, projectId: true, title: true } });
  const milestoneById = new Map(milestones.map((m) => [m.id, m]));
  const logs = await db.auditLog.findMany({
    where: {
      OR: [
        { entityType: "Project", entityId: { in: projects.map((p) => p.id) } },
        { entityType: "ProjectMilestone", entityId: { in: milestones.map((m) => m.id) } },
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: take * 4,
    include: { actor: { select: { name: true } } },
  });

  // Whether the person sees every milestone and task of a project, worked out once per project.
  const full = new Map<string, boolean>();
  const refOf = await requestRefs(logs.flatMap((e) => (typeof (e.changes as { request?: unknown } | null)?.request === "number" ? [(e.changes as { request: number }).request] : [])));
  const out: FeedEntry[] = [];
  for (const e of logs) {
    if (out.length >= take) break;
    if (!e.entityId) continue;
    const milestone = e.entityType === "ProjectMilestone" ? milestoneById.get(e.entityId) : undefined;
    const project = byId.get(milestone?.projectId ?? e.entityId);
    if (!project) continue;
    if (aboutParts(e.action, e.entityType)) {
      if (!full.has(project.id)) full.set(project.id, (await projectAccess(user, project.id))?.limit === null);
      if (!full.get(project.id)) continue;
    }
    const data = (e.changes ?? {}) as { detail?: string; title?: string; changes?: { label: string }[]; request?: number; minutes?: number };
    const detail =
      data.detail ??
      data.title ??
      (data.changes?.length ? `Changed: ${data.changes.map((c) => c.label).join(", ")}` : data.request ? `Request ${refOf(data.request)}` : data.minutes ? formatDuration(data.minutes) : null);
    out.push({
      id: e.id,
      title: FEED_LABELS[e.action] ?? fallback(e.action),
      detail,
      project,
      milestone: milestone ? { id: milestone.id, title: milestone.title } : null,
      by: e.actorType === "system" ? "System" : (e.actor?.name ?? "Someone"),
      at: e.createdAt,
      deleted: /(deleted|trashed|purged)$/.test(e.action),
    });
  }
  return out;
}
