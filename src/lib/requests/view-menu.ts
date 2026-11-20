// Phase 242: the request list's view menu in the reference's sections. Under Favourites and My
// groups come the Public views, then the Shared requests (the two shared-with-me views), each by
// name as the reference lists them; Trash and Archived requests sit at the foot. Pure.

import type { ViewKey } from "./queries";

/** The views shared with the person, in their own section. */
export const SHARED_REQUEST_VIEWS: readonly ViewKey[] = ["pending_shared", "shared"];

/** The views at the foot of the menu, in the reference's order (Trashed, then Archived). */
export const FOOT_REQUEST_VIEWS: readonly ViewKey[] = ["trash", "archived"];

const byName = <T extends { label: string }>(a: T, b: T) => a.label.localeCompare(b.label, "en", { sensitivity: "base" });

/**
 * The list's own views split into the menu's sections. My groups' views (All my groups and a view per
 * group) are the caller's and are left out here.
 */
export function requestViewSections<T extends { key: string; label: string }>(views: readonly T[]): { publicViews: T[]; shared: T[]; foot: T[] } {
  const shared = new Set<string>(SHARED_REQUEST_VIEWS);
  const foot = new Set<string>(FOOT_REQUEST_VIEWS);
  const own = views.filter((v) => v.key !== "my_groups");
  return {
    publicViews: own.filter((v) => !shared.has(v.key) && !foot.has(v.key)).sort(byName),
    shared: own.filter((v) => shared.has(v.key)).sort(byName),
    foot: FOOT_REQUEST_VIEWS.flatMap((k) => own.filter((v) => v.key === k)),
  };
}
