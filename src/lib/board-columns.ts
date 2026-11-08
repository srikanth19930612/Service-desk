// Each person's arrangement of the Activities board's columns, per grouping, as the reference's
// "Manage Status" panel keeps it: pinned columns first (they stay in view while the others
// scroll), the rest in the person's order, and owner columns they removed left out. Pure, so
// the page, the store and the tests share it.
import type { GroupBy } from "@/lib/activity-queue";

export type BoardPrefs = { order: string[]; pinned: string[]; hidden: string[] };
const EMPTY: BoardPrefs = { order: [], pinned: [], hidden: [] };
const GROUPS: readonly GroupBy[] = ["status", "priority", "owner", "module"];

const strings = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0))] : []);

/** One grouping's arrangement from what is stored (anything else reads as none). */
export function boardPrefsOf(saved: unknown, group: GroupBy): BoardPrefs {
  const all = saved && typeof saved === "object" && !Array.isArray(saved) ? (saved as Record<string, unknown>) : {};
  const mine = all[group];
  if (!mine || typeof mine !== "object" || Array.isArray(mine)) return EMPTY;
  const m = mine as Record<string, unknown>;
  // Only owner columns can be removed, as in the reference.
  return { order: strings(m.order), pinned: strings(m.pinned), hidden: group === "owner" ? strings(m.hidden) : [] };
}

/** What is stored with one grouping changed; null puts that grouping back to the standard columns. */
export function withBoardPrefs(saved: unknown, group: GroupBy, next: BoardPrefs | null): Record<string, BoardPrefs> {
  const out: Record<string, BoardPrefs> = {};
  for (const g of GROUPS) {
    const p = boardPrefsOf(saved, g);
    if (p.order.length || p.pinned.length || p.hidden.length) out[g] = p;
  }
  if (next === null) delete out[group];
  else out[group] = { order: strings(next.order), pinned: strings(next.pinned), hidden: group === "owner" ? strings(next.hidden) : [] };
  return out;
}

/**
 * The columns as this person arranged them: removed ones left out, the pinned first (in the
 * order they were pinned), then the rest in their saved order; columns the saved order does
 * not name keep their standard place after those it does.
 */
export function arrangeColumns<C extends { key: string }>(columns: C[], prefs: BoardPrefs): (C & { pinned: boolean })[] {
  const hidden = new Set(prefs.hidden);
  const shown = columns.filter((c) => !hidden.has(c.key));
  const rank = new Map(prefs.order.map((k, i) => [k, i]));
  const standard = new Map(shown.map((c, i) => [c.key, i]));
  const ordered = [...shown].sort((a, b) => (rank.get(a.key) ?? rank.size + standard.get(a.key)!) - (rank.get(b.key) ?? rank.size + standard.get(b.key)!));
  const pinRank = new Map(prefs.pinned.map((k, i) => [k, i]));
  const pinned = ordered.filter((c) => pinRank.has(c.key)).sort((a, b) => pinRank.get(a.key)! - pinRank.get(b.key)!);
  const rest = ordered.filter((c) => !pinRank.has(c.key));
  return [...pinned.map((c) => ({ ...c, pinned: true })), ...rest.map((c) => ({ ...c, pinned: false }))];
}

/** The arrangement with one column pinned or unpinned (a pinned column goes after those already pinned). */
export function togglePin(prefs: BoardPrefs, key: string): BoardPrefs {
  return prefs.pinned.includes(key) ? { ...prefs, pinned: prefs.pinned.filter((k) => k !== key) } : { ...prefs, pinned: [...prefs.pinned, key] };
}

/**
 * The arrangement with an owner column removed (and unpinned) or brought back: at the end of a
 * saved order, as the reference adds it, or in its standard place when there is none.
 */
export function setHidden(prefs: BoardPrefs, key: string, hide: boolean): BoardPrefs {
  if (hide) return { ...prefs, hidden: [...new Set([...prefs.hidden, key])], pinned: prefs.pinned.filter((k) => k !== key) };
  const order = prefs.order.filter((k) => k !== key);
  return { ...prefs, hidden: prefs.hidden.filter((k) => k !== key), order: order.length ? [...order, key] : [] };
}
