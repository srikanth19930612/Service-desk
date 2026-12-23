// Phase 193: the reference's Table Settings "Refresh frequency": how often a list reloads itself
// while it is open, each person's own choice per list (kept on their user record, as the reference
// keeps it across reloads). Pure, so the page, the save and the refresher share one reading.

/** The lists whose Table settings offer it (each a column list too). */
// Phase 213: and the request list.
// Phase 407: and the CMDB list.
// Phase 408: and the solution list.
export const REFRESH_LISTS = ["projects", "problems", "changes", "releases", "purchases", "projectTasks", "projectMilestones", "requests", "cmdb", "solutions"] as const;
export type RefreshList = (typeof REFRESH_LISTS)[number];
export const isRefreshList = (v: unknown): v is RefreshList => typeof v === "string" && (REFRESH_LISTS as readonly string[]).includes(v);

/** The reference's choices, in minutes; 0 is Never. */
export const REFRESH_MINUTES = [0, 3, 5, 10, 15, 30] as const;
export type RefreshMinutes = (typeof REFRESH_MINUTES)[number];

export const refreshLabel = (minutes: number) => (minutes === 0 ? "Never" : `${minutes} minutes`);

/** A refresh choice from a form or the store, or null when it is not one of the choices. */
export function refreshMinutes(v: unknown): RefreshMinutes | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : NaN;
  return (REFRESH_MINUTES as readonly number[]).includes(n) ? (n as RefreshMinutes) : null;
}

/** The stored choices, keeping only known lists with a valid, non-zero choice. */
function cleaned(saved: unknown): Partial<Record<RefreshList, RefreshMinutes>> {
  const out: Partial<Record<RefreshList, RefreshMinutes>> = {};
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return out;
  for (const [k, v] of Object.entries(saved)) {
    const m = refreshMinutes(v);
    if (isRefreshList(k) && m) out[k] = m;
  }
  return out;
}

/** This person's choice for a list; Never when they made none (or what is stored is not a choice). */
export function refreshFor(saved: unknown, list: RefreshList): RefreshMinutes {
  return cleaned(saved)[list] ?? 0;
}

/** The stored choices with one list changed; Never leaves the list out. */
export function withRefresh(saved: unknown, list: RefreshList, minutes: RefreshMinutes): Partial<Record<RefreshList, RefreshMinutes>> {
  const out = cleaned(saved);
  if (minutes === 0) delete out[list];
  else out[list] = minutes;
  return out;
}

/** What is going on in the page when a refresh comes due. */
export type PageState = {
  /** The browser tab is in the background. */
  hidden: boolean;
  /** A toolbar menu (views, columns, table settings, a bulk action) is open. */
  menuOpen: boolean;
  /** Rows are ticked for a bulk action. */
  selected: boolean;
  /** The cursor is in a field: a search, Quick add, a form. */
  typing: boolean;
};

/**
 * Whether a due refresh has to wait: a reload must not close a menu, drop ticked rows or wipe what
 * someone is typing, and a tab in the background reloads when it is looked at again.
 */
export function refreshWaits(state: PageState): boolean {
  return state.hidden || state.menuOpen || state.selected || state.typing;
}
