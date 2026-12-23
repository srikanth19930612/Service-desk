// Recently viewed records, for the header's "Recent" menu. Only ids are kept; each time the
// list is shown the records are looked up again through the viewer's access scope, so one
// they can no longer see drops out.
import { assetWhereFor } from "@/lib/assets/scope";
import type { CurrentUser } from "@/lib/auth/user-context";
import { changeWhereFor } from "@/lib/changes/scope";
import { ciWhereFor } from "@/lib/cmdb/service";
import { contractWhereFor } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { scopeFor } from "@/lib/permissions";
import { problemWhereFor } from "@/lib/problems/scope";
import { projectWhereFor } from "@/lib/projects/service";
import { purchaseWhereFor } from "@/lib/purchases/service";
import { releaseWhereFor } from "@/lib/releases/scope";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { sharedWithWhere, solutionRef } from "@/lib/solutions/service";

// Phase 405: solutions, contracts and purchase orders too. The type is plain text in the table, so
// new ones need no change to it; all types share the last 15.
export const RECENT_TYPES = ["Request", "Problem", "Change", "Release", "Asset", "Ci", "Project", "Solution", "Contract", "PurchaseOrder"] as const;
export type RecentType = (typeof RECENT_TYPES)[number];
const KEEP = 15;
const SHOW = 10;

/** Notes that the person opened a record (and forgets the oldest beyond the last 15). */
export async function trackView(userId: string, entityType: RecentType, entityId: string) {
  const viewedAt = new Date();
  await db.recentItem.upsert({
    where: { userId_entityType_entityId: { userId, entityType, entityId } },
    create: { userId, entityType, entityId, viewedAt },
    update: { viewedAt },
  });
  const old = await db.recentItem.findMany({ where: { userId }, orderBy: { viewedAt: "desc" }, skip: KEEP, select: { entityType: true, entityId: true } });
  if (old.length) await db.recentItem.deleteMany({ where: { userId, OR: old.map((o) => ({ entityType: o.entityType, entityId: o.entityId })) } });
}

export type RecentEntry = { type: RecentType; label: string; href: string };

const TYPE_LABEL: Record<RecentType, string> = {
  Request: "Request",
  Problem: "Problem",
  Change: "Change",
  Release: "Release",
  Asset: "Asset",
  Ci: "CI",
  Project: "Project",
  Solution: "Solution",
  Contract: "Contract",
  PurchaseOrder: "Purchase order",
};
export const recentTypeLabel = (t: RecentType) => TYPE_LABEL[t];

export async function recentFor(user: CurrentUser): Promise<RecentEntry[]> {
  const rows = await db.recentItem.findMany({ where: { userId: user.id }, orderBy: { viewedAt: "desc" }, take: KEEP });
  if (!rows.length) return [];
  const ids = (t: RecentType) => rows.filter((r) => r.entityType === t).map((r) => r.entityId);
  const found = new Map<string, RecentEntry>();
  const put = (type: RecentType, id: string, label: string, href: string) => found.set(`${type}:${id}`, { type, label, href });
  const [settings, itsm] = await Promise.all([getSetting("requests"), getSetting("itsm")]);
  const jobs: Promise<void>[] = [];
  const scoped = <W,>(where: W | null, list: string[], run: (where: W) => Promise<void>) => {
    if (where && list.length) jobs.push(run(where));
  };
  scoped(requestWhereFor(user, "view"), ids("Request"), async (w) => {
    for (const r of await db.request.findMany({ where: { AND: [w, { id: { in: ids("Request") } }] }, select: { id: true, number: true, kind: true, subject: true } }))
      put("Request", r.id, `${formatRef(r, settings)} ${r.subject}`, `/requests/${r.number}`);
  });
  scoped(problemWhereFor(user, "view"), ids("Problem"), async (w) => {
    for (const r of await db.problem.findMany({ where: { AND: [w, { id: { in: ids("Problem") } }] }, select: { id: true, number: true, title: true } }))
      put("Problem", r.id, `${itsm.problemPrefix}${r.number} ${r.title}`, `/problems/${r.number}`);
  });
  scoped(changeWhereFor(user, "view"), ids("Change"), async (w) => {
    for (const r of await db.change.findMany({ where: { AND: [w, { id: { in: ids("Change") } }] }, select: { id: true, number: true, title: true } }))
      put("Change", r.id, `${itsm.changePrefix}${r.number} ${r.title}`, `/changes/${r.number}`);
  });
  scoped(releaseWhereFor(user, "view"), ids("Release"), async (w) => {
    for (const r of await db.release.findMany({ where: { AND: [w, { id: { in: ids("Release") } }] }, select: { id: true, number: true, title: true } }))
      put("Release", r.id, `${itsm.releasePrefix}${r.number} ${r.title}`, `/releases/${r.number}`);
  });
  scoped(assetWhereFor(user, "view"), ids("Asset"), async (w) => {
    for (const r of await db.asset.findMany({ where: { AND: [w, { id: { in: ids("Asset") } }] }, select: { id: true, name: true } })) put("Asset", r.id, r.name, `/assets/${r.id}`);
  });
  scoped(ciWhereFor(user, "view"), ids("Ci"), async (w) => {
    for (const r of await db.ci.findMany({ where: { AND: [w, { id: { in: ids("Ci") } }] }, select: { id: true, name: true } })) put("Ci", r.id, r.name, `/cmdb/${r.id}`);
  });
  scoped(projectWhereFor(user, "view"), ids("Project"), async (w) => {
    for (const r of await db.project.findMany({ where: { AND: [w, { id: { in: ids("Project") } }] }, select: { id: true, title: true } })) put("Project", r.id, r.title, `/projects/${r.id}`);
  });
  // Phase 405. An article is shown as its own page allows it: the view permission, shared with the
  // person (or theirs, or they approve), and not in the trash.
  const solutionViewer = { id: user.id, groupIds: user.groupIds, canApprove: Boolean(scopeFor(user.grants, "solutions", "approve")) };
  scoped(scopeFor(user.grants, "solutions", "view") ? sharedWithWhere(solutionViewer) : null, ids("Solution"), async (w) => {
    const { prefix } = await getSetting("solutions");
    for (const r of await db.solution.findMany({ where: { AND: [w, { isDeleted: false }, { id: { in: ids("Solution") } }] }, select: { id: true, number: true, title: true } }))
      put("Solution", r.id, `${solutionRef(r.number, prefix)} ${r.title}`, `/solutions/${r.number}`);
  });
  // Contracts and purchase orders through their own view scope, which leaves the trash out.
  scoped(contractWhereFor(user, "view"), ids("Contract"), async (w) => {
    const { contractPrefix } = await getSetting("operations");
    for (const r of await db.contract.findMany({ where: { AND: [w, { id: { in: ids("Contract") } }] }, select: { id: true, number: true, name: true } }))
      put("Contract", r.id, `${contractPrefix}${r.number} ${r.name}`, `/contracts/${r.id}`);
  });
  scoped(purchaseWhereFor(user, "view"), ids("PurchaseOrder"), async (w) => {
    const { purchasePrefix } = await getSetting("operations");
    for (const r of await db.purchaseOrder.findMany({ where: { AND: [w, { id: { in: ids("PurchaseOrder") } }] }, select: { id: true, number: true, title: true } }))
      put("PurchaseOrder", r.id, `${purchasePrefix}${r.number} ${r.title}`, `/purchases/${r.id}`);
  });
  await Promise.all(jobs);
  return rows
    .map((r) => found.get(`${r.entityType}:${r.entityId}`))
    .filter((e): e is RecentEntry => Boolean(e))
    .slice(0, SHOW);
}
