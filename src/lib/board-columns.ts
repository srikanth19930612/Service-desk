// Each person's arrangement of the Activities board's columns, per grouping, as the reference's
// "Manage Status" panel keeps it: pinned columns first (they stay in view while the others
// scroll), the rest in the person's order, and owner columns they removed left out. Pure, so
// the page, the store and the tests share it.
import type { GroupBy } from "@/lib/activity-queue";
import { BOARD_BY, type BoardBy } from "@/lib/requests/board";

export type BoardPrefs = { order: string[]; pinned: string[]; hidden: string[] };
const EMPTY: BoardPrefs = { order: [], pinned: [], hidden: [] };
const GROUPS: readonly GroupBy[] = ["status", "priority", "owner", "module"];

const strings = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0))] : []);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const filled = (p: BoardPrefs) => p.order.length > 0 || p.pinned.length > 0 || p.hidden.length > 0;

/**
 * Phase 409: the request board's arrangements are kept beside the Activities board's, under a key
 * of their own with a grouping each. The two boards do not share one: the Activities board names
 * its status columns, the request board keys them by id, and their groupings differ.
 */
export const REQUEST_BOARDS = "requests";
const REQUEST_GROUPS = Object.keys(BOARD_BY) as BoardBy[];
/** The columns one stored arrangement may name at most. */
const MAX_COLUMNS = 300;

/** Every grouping of the request board that has an arrangement, as stored (anything else is dropped). */
function requestBoardsOf(saved: unknown): Partial<Record<BoardBy, BoardPrefs>> {
  const all = record(record(saved)[REQUEST_BOARDS]);
  const out: Partial<Record<BoardBy, BoardPrefs>> = {};
  for (const by of REQUEST_GROUPS) {
    const m = record(all[by]);
    // The request board removes no column: a hidden one would hide its requests.
    const p: BoardPrefs = { order: strings(m.order).slice(0, MAX_COLUMNS), pinned: strings(m.pinned).slice(0, MAX_COLUMNS), hidden: [] };
    if (filled(p)) out[by] = p;
  }
  return out;
}

/** One grouping's arrangement of the request board from what is stored (anything else reads as none). */
export function requestBoardPrefsOf(saved: unknown, by: BoardBy): BoardPrefs {
  return requestBoardsOf(saved)[by] ?? EMPTY;
}

/**
 * What is stored with one grouping of the request board changed; null puts it back to the standard
 * columns. The Activities board's arrangements are kept as they are.
 */
export function withRequestBoardPrefs(saved: unknown, by: BoardBy, next: BoardPrefs | null): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const g of GROUPS) {
    const p = boardPrefsOf(saved, g);
    if (filled(p)) out[g] = p;
  }
  const boards = requestBoardsOf(saved);
  if (next === null) delete boards[by];
  else {
    const p: BoardPrefs = { order: strings(next.order).slice(0, MAX_COLUMNS), pinned: strings(next.pinned).slice(0, MAX_COLUMNS), hidden: [] };
    if (filled(p)) boards[by] = p;
    else delete boards[by];
  }
  if (Object.keys(boards).length) out[REQUEST_BOARDS] = boards;
  return out;
}

/**
 * Phase 409: the arrangement the request board's Manage columns panel saves: the columns it
 * listed, in its order (`keys`), and which of them are pinned. A column the board did not show
 * just then (a completed status with nothing in it, a technician without requests in the view)
 * keeps its place after them and its pin, for when it is back. Pins already made keep their
 * order; new ones go after them.
 */
export function savedArrangement(current: BoardPrefs, keys: string[], pinned: string[]): BoardPrefs {
  const listed = new Set(keys);
  const pin = new Set(pinned.filter((k) => listed.has(k)));
  return {
    order: [...new Set([...keys, ...current.order])],
    pinned: [...current.pinned.filter((k) => pin.has(k) || !listed.has(k)), ...[...pin].filter((k) => !current.pinned.includes(k))],
    hidden: [],
  };
}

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
export function withBoardPrefs(saved: unknown, group: GroupBy, next: BoardPrefs | null): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const g of GROUPS) {
    const p = boardPrefsOf(saved, g);
    if (p.order.length || p.pinned.length || p.hidden.length) out[g] = p;
  }
  if (next === null) delete out[group];
  else out[group] = { order: strings(next.order), pinned: strings(next.pinned), hidden: group === "owner" ? strings(next.hidden) : [] };
  // Phase 409: the request board's arrangements ride along untouched.
  const boards = requestBoardsOf(saved);
  if (Object.keys(boards).length) out[REQUEST_BOARDS] = boards;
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
