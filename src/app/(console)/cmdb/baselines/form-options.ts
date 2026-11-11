import { businessViewWhereFor } from "@/lib/cmdb/business-views";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

/** CI types as a tree in one list: each under its parent, indented by depth. */
export function typeTreeOptions(types: { id: string; name: string; parentId: string | null }[]) {
  const known = new Set(types.map((t) => t.id));
  const children = new Map<string | null, typeof types>();
  for (const t of types) {
    const parent = t.parentId && known.has(t.parentId) && t.parentId !== t.id ? t.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), t]);
  }
  const out: { value: string; label: string }[] = [];
  const placed = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const t of (children.get(parent) ?? []).sort((a, b) => a.name.localeCompare(b.name))) {
      if (placed.has(t.id)) continue;
      placed.add(t.id);
      out.push({ value: t.id, label: `${"   ".repeat(depth)}${t.name}` });
      walk(t.id, depth + 1);
    }
  };
  walk(null, 0);
  // Types caught in a parent loop are listed at the end.
  for (const t of types) if (!placed.has(t.id)) out.push({ value: t.id, label: t.name });
  return out;
}

/** The choices on the configuration form; `keep` holds ids already chosen that are now switched off. */
export async function configFormOptions(user: CurrentUser, keep: { types?: string[]; states?: string[]; sites?: string[] } = {}) {
  const viewsWhere = businessViewWhereFor(user);
  const [types, states, sites, views] = await Promise.all([
    db.ciType.findMany({ where: { OR: [{ isActive: true }, { id: { in: keep.types ?? [] } }] }, select: { id: true, name: true, parentId: true } }),
    db.ciState.findMany({ where: { OR: [{ isActive: true }, { id: { in: keep.states ?? [] } }] }, orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, type: true } }),
    db.site.findMany({ where: { OR: [{ isActive: true }, { id: { in: keep.sites ?? [] } }] }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    viewsWhere ? db.businessView.findMany({ where: viewsWhere, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 500 }) : [],
  ]);
  // A choice deleted since stays picked, named as deleted, so saving says it no longer exists
  // instead of the select falling back to "Any" and quietly widening the configuration.
  const gone = (ids: string[] | undefined, have: { id: string }[], label: string) =>
    [...new Set(ids ?? [])].filter((id) => !have.some((h) => h.id === id)).map((id) => ({ value: id, label }));
  return {
    types: [...typeTreeOptions(types), ...gone(keep.types, types, "(deleted CI type)")],
    states: [...states.map((s) => ({ value: s.id, label: s.type === "END_OF_LIFE" ? `${s.name} (end of life)` : s.name })), ...gone(keep.states, states, "(deleted state)")],
    sites: [...sites.map((s) => ({ value: s.id, label: s.name })), ...gone(keep.sites, sites, "(deleted site)")],
    views: views.map((v) => ({ value: v.id, label: v.name })),
  };
}
