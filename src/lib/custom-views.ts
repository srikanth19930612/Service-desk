// Custom views of the change, release and problem lists: a name, conditions, and who sees them (the
// reference's "Make this view as a private custom view"; unticked, everyone who sees the list
// does). Kept in SavedView next to the request list's views, with the conditions as `cv=<json>`.
import { db } from "@/lib/db";
import type { ViewModule } from "@/lib/custom-view-fields";
import { CRITERIA_PARAM, type Criteria } from "@/lib/record-criteria";

/** Views one person may keep on one list (as on the request list). */
export const MAX_CUSTOM_VIEWS = 30;

export class CustomViewError extends Error {
  constructor(
    message: string,
    readonly field?: "name",
  ) {
    super(message);
  }
}

export type CustomView = { id: string; name: string; isPublic: boolean; mine: boolean; ownerName: string; criteria: string };

const toView = (userId: string) => (v: { id: string; name: string; isPublic: boolean; userId: string; params: string; user: { name: string } }): CustomView => ({
  id: v.id,
  name: v.name,
  isPublic: v.isPublic,
  mine: v.userId === userId,
  ownerName: v.user.name,
  criteria: new URLSearchParams(v.params).get(CRITERIA_PARAM) ?? "",
});

/** The views a person sees on a list: their own (public or not) and everyone's public ones, by name. */
export async function listCustomViews(userId: string, module: ViewModule): Promise<CustomView[]> {
  const rows = await db.savedView.findMany({
    where: { module, OR: [{ userId }, { isPublic: true }] },
    orderBy: [{ name: "asc" }, { createdAt: "asc" }],
    include: { user: { select: { name: true } } },
  });
  return rows.map(toView(userId));
}

/** One view, when the person may see it; null otherwise (gone, someone else's private view, another list). */
export async function findCustomView(userId: string, module: ViewModule, id: string): Promise<CustomView | null> {
  if (!id || id.length > 40) return null;
  const v = await db.savedView.findFirst({ where: { id, module, OR: [{ userId }, { isPublic: true }] }, include: { user: { select: { name: true } } } });
  return v ? toView(userId)(v) : null;
}

/**
 * Creates a view, or changes one of the person's own (`id`). Names are unique per person and
 * list, whatever the case; two people may each have a public view of the same name.
 */
export async function saveCustomView(input: { userId: string; module: ViewModule; id?: string | null; name: string; criteria: Criteria; isPublic: boolean }) {
  const name = input.name.trim().slice(0, 60);
  if (!name) throw new CustomViewError("Name the view.", "name");
  if (!input.criteria.conditions.length) throw new CustomViewError("Add at least one condition.");
  const params = new URLSearchParams({ [CRITERIA_PARAM]: JSON.stringify(input.criteria) }).toString();
  const { userId, module } = input;
  const clash = await db.savedView.findFirst({
    where: { userId, module, name: { equals: name, mode: "insensitive" }, ...(input.id ? { NOT: { id: input.id } } : {}) },
    select: { id: true },
  });
  if (clash) throw new CustomViewError("You already have a view of that name.", "name");
  if (input.id) {
    const own = await db.savedView.findFirst({ where: { id: input.id, userId, module }, select: { id: true } });
    if (!own) throw new CustomViewError("You can change only your own views.");
    return db.savedView.update({ where: { id: input.id }, data: { name, params, isPublic: input.isPublic } });
  }
  if ((await db.savedView.count({ where: { userId, module } })) >= MAX_CUSTOM_VIEWS) {
    throw new CustomViewError(`You can keep up to ${MAX_CUSTOM_VIEWS} views on this list. Delete one first.`);
  }
  return db.savedView.create({ data: { userId, module, name, params, columns: [], isPublic: input.isPublic } });
}

/** Deletes one of the person's own views. */
export async function deleteCustomView(userId: string, module: ViewModule, id: string) {
  const { count } = await db.savedView.deleteMany({ where: { id, userId, module } });
  return count > 0;
}
