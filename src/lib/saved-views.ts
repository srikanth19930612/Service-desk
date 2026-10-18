// Per-person saved views of the request list: a name, the list's filters and its columns.
import { db } from "@/lib/db";
import { normaliseViewQuery } from "@/lib/requests/list-columns";

const MAX_VIEWS = 30;

export class SavedViewError extends Error {}

export const listSavedViews = (userId: string, module = "requests") =>
  db.savedView.findMany({ where: { userId, module }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });

/** Saves (or replaces, by name) a view of the request list from its query string. */
export async function saveView(userId: string, rawName: string, query: string) {
  const name = rawName.trim().slice(0, 60);
  if (!name) throw new SavedViewError("Name the view.");
  const { params, columns } = normaliseViewQuery(query);
  const existing = await db.savedView.findUnique({ where: { userId_module_name: { userId, module: "requests", name } } });
  if (!existing && (await db.savedView.count({ where: { userId, module: "requests" } })) >= MAX_VIEWS) {
    throw new SavedViewError(`You can keep up to ${MAX_VIEWS} views. Remove one first.`);
  }
  return db.savedView.upsert({
    where: { userId_module_name: { userId, module: "requests", name } },
    create: { userId, module: "requests", name, params, columns },
    update: { params, columns },
  });
}

export async function deleteView(userId: string, id: string) {
  const { count } = await db.savedView.deleteMany({ where: { id, userId } });
  return count > 0;
}

/** Link for a saved view; columns are added as repeated `col` values. */
export function viewHref(v: { params: string; columns: string[] }) {
  const sp = new URLSearchParams(v.params);
  for (const c of v.columns) sp.append("col", c);
  const s = sp.toString();
  return `/requests${s ? `?${s}` : ""}`;
}
