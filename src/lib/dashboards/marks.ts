// Phase 379: favourite and pinned dashboards. A person stars dashboards (built-in or custom) to
// list them first in the dashboard switcher, and pins dashboards to keep them as links on the dashboard
// toolbar. Kept on their user record as { favourites, pinned }, each a list of dashboard names:
// a built-in key ("releases") or a custom one ("d:<id>"). Pure.
import { isDashboardKey } from "@/lib/dashboard-layout";
import { DASHBOARD_PATH } from "./href";
import { customIdOf } from "./instances";

/** Dashboards each list keeps at most. */
export const MAX_MARKED = 10;

export const MARKS = ["favourites", "pinned"] as const;
export type Mark = (typeof MARKS)[number];
export type Marks = Record<Mark, string[]>;
export const isMark = (v: unknown): v is Mark => v === "favourites" || v === "pinned";

/** A dashboard's name as a mark keeps it: a built-in key, or "d:<id>" for a custom one. */
export const isDashboardRef = (v: unknown): v is string => isDashboardKey(v) || customIdOf(v) !== null;

/** The stored marks, keeping well-formed names once each, in their order. */
export function marksOf(saved: unknown): Marks {
  const out: Marks = { favourites: [], pinned: [] };
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return out;
  for (const m of MARKS) {
    const v = (saved as Record<string, unknown>)[m];
    if (Array.isArray(v)) out[m] = [...new Set(v.filter(isDashboardRef))].slice(0, MAX_MARKED);
  }
  return out;
}

/**
 * The marks with one dashboard added to a list (at its end) or, when it is there, taken off.
 * `full`: the list already holds the most it may, so nothing was added.
 */
export function toggleMark(marks: Marks, mark: Mark, ref: string): { marks: Marks; full: boolean } {
  const list = marks[mark];
  if (list.includes(ref)) return { marks: { ...marks, [mark]: list.filter((r) => r !== ref) }, full: false };
  if (list.length >= MAX_MARKED) return { marks, full: true };
  return { marks: { ...marks, [mark]: [...list, ref] }, full: false };
}

/** The marked dashboards the person may still see, in their order (deleted or unshared ones drop out). */
export const stillVisible = (list: string[], visible: ReadonlySet<string>) => list.filter((r) => visible.has(r));

/**
 * Where the page goes back to after a mark changes: the dashboard's own address on this site, or the
 * standard dashboard. Anything else (another site, another page) is not followed.
 */
export function backTo(raw: unknown): string {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return DASHBOARD_PATH;
  try {
    const url = new URL(raw, "http://home.invalid");
    if (url.origin !== "http://home.invalid" || url.pathname !== DASHBOARD_PATH) return DASHBOARD_PATH;
    url.searchParams.delete("full");
    return `${DASHBOARD_PATH}${url.search}`;
  } catch {
    return DASHBOARD_PATH;
  }
}
