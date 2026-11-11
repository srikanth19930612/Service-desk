"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, type CurrentUser } from "@/lib/auth/session";
import {
  businessViewWhereFor,
  canManageViews,
  createBusinessView,
  deleteBusinessView,
  edgesFor,
  saveBusinessViewLayout,
  updateBusinessView,
  viewCis,
  type LayoutInput,
  type ViewCi,
} from "@/lib/cmdb/business-views";
import type { ViewEdge } from "@/lib/cmdb/business-view-graph";
import { LIVE_DOWNTIME } from "@/lib/cmdb/downtimes";
import { addRelationships, ciWhereFor, CmdbError, type CmdbActor } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";

const actorOf = (u: CurrentUser): CmdbActor => ({ id: u.id, name: u.name, type: "user" });
const LIST = "/cmdb/business-views";

function fail(err: unknown): NonNullable<FormState> {
  if (err instanceof CmdbError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

/** The view, when the person can see its base CI. */
async function visibleView(user: CurrentUser, id: string) {
  const where = businessViewWhereFor(user);
  return where ? db.businessView.findFirst({ where: { AND: [where, { id }] } }) : null;
}

const text = (formData: FormData, key: string) => String(formData.get(key) ?? "").trim();

export async function createBusinessViewAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!canManageViews(user)) return { error: "You cannot make business views." };
  let id: string;
  try {
    id = (await createBusinessView(user, text(formData, "baseCiId"), { name: text(formData, "name"), description: text(formData, "description") }, actorOf(user))).id;
  } catch (err) {
    return fail(err);
  }
  revalidatePath(LIST);
  redirect(`${LIST}/${id}`);
}

export async function updateBusinessViewAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!canManageViews(user) || !(await visibleView(user, id))) return { error: "You cannot change this business view." };
  try {
    await updateBusinessView(id, { name: text(formData, "name"), description: text(formData, "description") }, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(LIST);
  redirect(`${LIST}/${id}`);
}

export async function deleteBusinessViewAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!canManageViews(user) || !(await visibleView(user, id))) return { error: "You cannot delete this business view." };
  try {
    await deleteBusinessView(id, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(LIST);
  redirect(LIST);
}

/** Saves the diagram's layout, expanded CIs and places. */
export async function saveLayoutAction(id: string, input: LayoutInput): Promise<NonNullable<FormState> & { savedAt?: string }> {
  const user = await requireUser();
  if (!canManageViews(user) || !(await visibleView(user, id))) return { error: "You cannot change this business view." };
  try {
    const view = await saveBusinessViewLayout(user, id, input, actorOf(user));
    revalidatePath(LIST);
    revalidatePath(`${LIST}/${id}`);
    return { ok: true, message: "Business view saved.", savedAt: view.updatedAt.toISOString() };
  } catch (err) {
    return fail(err);
  }
}

export type Neighbours = { edges: Record<string, ViewEdge[]>; cis: ViewCi[] } | { error: string };

/** The relationships of `ciIds` and the CIs at their other ends, for expanding CIs on the canvas. */
export async function neighboursAction(viewId: string, ciIds: string[]): Promise<Neighbours> {
  const user = await requireUser();
  const scope = ciWhereFor(user, "view");
  if (!scope || !(await visibleView(user, viewId))) return { error: "You cannot see this business view." };
  const ids = [...new Set(ciIds)].slice(0, 50);
  const visible = (await db.ci.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true } })).map((c) => c.id);
  const edges = await edgesFor(scope, visible);
  const others = new Set<string>(visible);
  for (const list of edges.values()) for (const e of list) others.add(e.fromId).add(e.toId);
  return { edges: Object.fromEntries(edges), cis: await viewCis(scope, [...others], ciWhereFor(user, "edit")) };
}

/** Add Relationship on the canvas: one type from the CI to each picked CI (or the other way). */
export async function addRelationshipsAction(viewId: string, sourceId: string, _: FormState, formData: FormData): Promise<NonNullable<FormState> & { changed?: string[] }> {
  const user = await requireUser();
  const editable = ciWhereFor(user, "edit");
  const scope = ciWhereFor(user, "view");
  if (!editable || !scope || !(await visibleView(user, viewId)) || !(await db.ci.findFirst({ where: { AND: [editable, { id: sourceId }] }, select: { id: true } }))) {
    return { error: "You cannot change this CI." };
  }
  const [direction, typeId] = text(formData, "relationship").split(":");
  if (!typeId || (direction !== "out" && direction !== "in")) return { fieldErrors: { relationship: ["Choose a relationship."] } };
  const wanted = [...new Set(formData.getAll("otherIds").map(String).filter(Boolean))];
  const seen = (await db.ci.findMany({ where: { AND: [scope, { id: { in: wanted } }] }, select: { id: true } })).map((c) => c.id);
  if (wanted.some((id) => !seen.includes(id))) return { fieldErrors: { otherIds: ["Pick CIs you can see."] } };
  try {
    const { added, skipped } = await addRelationships(sourceId, wanted, typeId, direction, actorOf(user));
    revalidatePath(`/cmdb/${sourceId}`);
    const parts = [added.length ? `Related to ${added.join(", ")}.` : "", skipped.length ? `Already related: ${skipped.join(", ")}.` : ""].filter(Boolean);
    return { ok: true, message: parts.join(" "), changed: [sourceId, ...wanted] };
  } catch (err) {
    return fail(err);
  }
}

export type CiPanel = {
  id: string;
  name: string;
  type: string;
  state: string;
  stateColor: string | null;
  owner: string | null;
  managedBy: string | null;
  site: string | null;
  asset: { id: string; tag: string } | null;
  description: string | null;
  problems: number;
  changes: number;
  releases: number;
  downNow: boolean;
  canEdit: boolean;
};

/** A CI's details for the canvas side panel. */
export async function ciPanelAction(viewId: string, ciId: string): Promise<CiPanel | { error: string }> {
  const user = await requireUser();
  const scope = ciWhereFor(user, "view");
  if (!scope || !(await visibleView(user, viewId))) return { error: "You cannot see this business view." };
  const ci = await db.ci.findFirst({
    where: { AND: [scope, { id: ciId }] },
    include: {
      ciType: { select: { name: true } },
      state: { select: { name: true, color: true } },
      owner: { select: { name: true } },
      managedBy: { select: { name: true } },
      site: { select: { name: true } },
      asset: { select: { id: true, tag: true } },
    },
  });
  if (!ci) return { error: "That CI is not available." };
  const now = new Date();
  const editable = ciWhereFor(user, "edit");
  const [problems, changes, releases, downNow, canEdit] = await Promise.all([
    db.problemCi.count({ where: { ciId, problem: { isDeleted: false, status: { notIn: ["RESOLVED", "CLOSED", "CANCELLED"] } } } }),
    db.changeCi.count({ where: { ciId, change: { isDeleted: false, completedAt: null } } }),
    db.releaseCi.count({ where: { ciId, release: { isDeleted: false, completedAt: null } } }),
    db.ciDowntime.count({ where: { AND: [LIVE_DOWNTIME, { cis: { some: { ciId } } }, { OR: [{ actualStart: { lte: now }, actualEnd: null }, { actualStart: null, scheduledStart: { lte: now }, scheduledEnd: { gte: now } }] }] } }),
    editable ? db.ci.count({ where: { AND: [editable, { id: ciId }] } }) : 0,
  ]);
  return {
    id: ci.id,
    name: ci.name,
    type: ci.ciType.name,
    state: ci.state.name,
    stateColor: ci.state.color,
    owner: ci.owner?.name ?? null,
    managedBy: ci.managedBy?.name ?? null,
    site: ci.site?.name ?? null,
    asset: ci.asset,
    description: ci.description,
    problems,
    changes,
    releases,
    downNow: downNow > 0,
    canEdit: canEdit > 0,
  };
}
