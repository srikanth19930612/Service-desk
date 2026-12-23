// Phase 373: the CMDB list's address, as the CMDB dashboard's links build it: a CI type, a state
// (an id, or "active" / "eol" for every state of that type) and a site ("none": without one).
// Phase 407: and what the list itself adds: the types under the open type (`sub=1`), a view (My
// CIs, Not linked to an asset), an owner, the sort and the rows per page. Pure.
import type { Prisma } from "@/generated/prisma/client";
import type { SortColumn, SortDir } from "@/lib/list-table";

export type CiFilter = {
  type: string;
  state: string;
  site: string;
  /**
   * Phase 407: the open type with every type under it (typeAndBelow). Given, it takes the place of
   * the exact `type`; left out, the type is exact, as the dashboard's links count it.
   */
  typeIds?: string[];
  /** Phase 407: an owner's id, or "none" for CIs nobody owns. */
  owner?: string;
  /** Phase 407: the viewer's id, for the CIs they own or manage (the My CIs view). */
  mine?: string;
  /** Phase 407: only CIs that stand for no asset. */
  unlinked?: boolean;
};
const ID = /^[A-Za-z0-9_-]{1,40}$/;

export function ciSiteOf(v: unknown): string {
  return typeof v === "string" && (v === "none" || ID.test(v)) ? v : "";
}

/** Phase 407: an owner from the address: a person's id, "none", or "" for anything else. */
export const ciOwnerOf = ciSiteOf;

/** Phase 407: the views the address names; In service and End of life are the `state` values "active" and "eol". */
export const CI_VIEWS = { mine: "My CIs", unlinked: "Not linked to an asset" } as const;
export type CiView = keyof typeof CI_VIEWS;
export function ciViewOf(v: unknown): CiView | "" {
  return typeof v === "string" && Object.hasOwn(CI_VIEWS, v) ? (v as CiView) : "";
}

/** The CIs of the type, state and site (each "" for any), as the CMDB list filters them. */
export function ciFilterWhere(f: CiFilter): Prisma.CiWhereInput[] {
  const out: Prisma.CiWhereInput[] = [];
  if (f.typeIds?.length) out.push({ ciTypeId: { in: f.typeIds } });
  else if (f.type) out.push({ ciTypeId: f.type });
  if (f.state) out.push(f.state === "active" ? { state: { type: "ACTIVE" } } : f.state === "eol" ? { state: { type: "END_OF_LIFE" } } : { stateId: f.state });
  if (f.site) out.push({ siteId: f.site === "none" ? null : f.site });
  if (f.owner) out.push({ ownerId: f.owner === "none" ? null : f.owner });
  if (f.mine) out.push({ OR: [{ ownerId: f.mine }, { managedById: f.mine }] });
  if (f.unlinked) out.push({ assetId: null });
  return out;
}

export function cmdbListHref(f: Partial<CiFilter>): string {
  const q = new URLSearchParams();
  for (const k of ["type", "state", "site"] as const) if (f[k]) q.set(k, f[k]!);
  const s = q.toString();
  return s ? `/cmdb?${s}` : "/cmdb";
}

/** Phase 407: the rows a page of the CMDB list shows unless the person picks another size. */
export const CMDB_PAGE_SIZE = 50;

/** Phase 407: the columns the list can be sorted by (Table settings). */
export const CI_SORTS = {
  name: { label: "Name", field: "name" },
  type: { label: "CI type", field: "ciType.name" },
  state: { label: "State", field: "state.name" },
  owner: { label: "Owner", field: "owner.name" },
  site: { label: "Site", field: "site.name" },
  created: { label: "Created", field: "createdAt" },
  updated: { label: "Updated", field: "updatedAt" },
} satisfies Record<string, SortColumn>;
export type CiSort = keyof typeof CI_SORTS;

/**
 * The order of the list: the chosen column, then the name and the id so rows that tie keep their
 * place from page to page (a CI has no record number). No column: by name, as the list always was.
 */
export function ciOrderBy(sort: CiSort | null, dir: SortDir): Prisma.CiOrderByWithRelationInput[] {
  if (!sort) return [{ name: "asc" }, { id: "asc" }];
  const by = CI_SORTS[sort].field.split(".").reduceRight<unknown>((inner, key) => ({ [key]: inner }), dir) as Prisma.CiOrderByWithRelationInput;
  return sort === "name" ? [by, { id: "asc" }] : [by, { name: "asc" }, { id: "asc" }];
}

/** Everything the list keeps in its address. Empty values and the list's own defaults are left out. */
export type CmdbAddress = {
  type?: string;
  /** With the types under `type`. */
  sub?: boolean;
  view?: string;
  state?: string;
  site?: string;
  owner?: string;
  q?: string;
  sort?: string | null;
  dir?: string | null;
  size?: number | null;
  page?: number | null;
};

/** The list's address for these values, always in the same order; "/cmdb" when there is nothing to say. */
export function cmdbHref(a: CmdbAddress): string {
  const q = new URLSearchParams();
  if (a.type) q.set("type", a.type);
  if (a.type && a.sub) q.set("sub", "1");
  if (a.view) q.set("view", a.view);
  if (a.state) q.set("state", a.state);
  if (a.site) q.set("site", a.site);
  if (a.owner) q.set("owner", a.owner);
  if (a.q) q.set("q", a.q);
  if (a.sort) {
    q.set("sort", a.sort);
    if (a.dir) q.set("dir", a.dir);
  }
  if (a.size && a.size !== CMDB_PAGE_SIZE) q.set("size", String(a.size));
  if (a.page && a.page > 1) q.set("page", String(a.page));
  const s = q.toString();
  return s ? `/cmdb?${s}` : "/cmdb";
}

type TypeRow = { id: string; parentId: string | null };

/**
 * Phase 407: how many CIs each type's tree row opens: its own and those of every type under it,
 * whether or not those types are still active. `own` is the count per exact type, already inside
 * what the person may see. A loop in the parents counts no CI twice.
 */
export function rolledUpCounts(types: TypeRow[], own: Map<string, number>): Map<string, number> {
  const children = new Map<string, string[]>();
  for (const t of types) if (t.parentId && t.parentId !== t.id) children.set(t.parentId, [...(children.get(t.parentId) ?? []), t.id]);
  const out = new Map<string, number>();
  for (const t of types) {
    const seen = new Set([t.id]);
    const queue = [t.id];
    let n = 0;
    for (let i = 0; i < queue.length; i++) {
      n += own.get(queue[i]) ?? 0;
      for (const c of children.get(queue[i]) ?? []) {
        if (!seen.has(c)) {
          seen.add(c);
          queue.push(c);
        }
      }
    }
    out.set(t.id, n);
  }
  return out;
}

/** Whether any type hangs under this one (then its tree row and breadcrumb open it with its sub-types). */
export function hasSubTypes(types: TypeRow[], id: string): boolean {
  return types.some((t) => t.parentId === id && t.id !== id);
}

/** A long description, cut for a list cell. */
export function clampText(text: string | null | undefined, max = 160): string {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}
