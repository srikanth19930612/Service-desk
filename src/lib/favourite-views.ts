// Phase 218: the reference's favourite views. A star on a view in a list's view menu adds it to the
// person's Favourites at the top of the menu (a built-in view by its key, a custom or saved view as
// `cv:<id>`); the star again takes it off. Phase 219: the request list too, and favourites move up
// and down (the reference drags them). Kept per person and per list on their user record. Pure.
import { VIEW_MODULES } from "@/lib/custom-view-catalogues";

/** The lists whose view menu has favourites: those with custom views, and the request list. */
export const FAVOURITE_LISTS = [...VIEW_MODULES, "requests"] as const;
export type FavouriteList = (typeof FAVOURITE_LISTS)[number];
export const isFavouriteList = (v: unknown): v is FavouriteList => typeof v === "string" && (FAVOURITE_LISTS as readonly string[]).includes(v);

/**
 * A favourite's key: a built-in view's key (the request list's have underscores, and its group views
 * are `grp_<group id>`), or a view's id behind `cv:`.
 */
const KEY = /^(?:[a-zA-Z][a-zA-Z0-9_]{0,49}|cv:[a-z0-9]{10,40})$/;
export const isFavouriteKey = (v: unknown): v is string => typeof v === "string" && KEY.test(v);
export const customViewKey = (id: string) => `cv:${id}`;

/** Favourites a list keeps at most. */
export const MAX_FAVOURITES = 20;

type Stored = Partial<Record<FavouriteList, string[]>>;

/** The stored favourites, keeping known lists and well-formed keys, once each. */
function cleaned(saved: unknown): Stored {
  const out: Stored = {};
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return out;
  for (const [k, v] of Object.entries(saved)) {
    if (!isFavouriteList(k) || !Array.isArray(v)) continue;
    const keys = [...new Set(v.filter(isFavouriteKey))].slice(0, MAX_FAVOURITES);
    if (keys.length) out[k] = keys;
  }
  return out;
}

/** This person's favourites on a list, in their order. */
export function favouritesFor(saved: unknown, list: FavouriteList): string[] {
  return cleaned(saved)[list] ?? [];
}

function withKeys(out: Stored, list: FavouriteList, keys: string[]): Stored {
  if (keys.length) out[list] = keys.slice(-MAX_FAVOURITES);
  else delete out[list];
  return out;
}

/** The stored favourites with one view starred or not; the newest star goes last, up to MAX_FAVOURITES. */
export function withFavourite(saved: unknown, list: FavouriteList, key: string, on: boolean): Stored {
  const out = cleaned(saved);
  const keys = (out[list] ?? []).filter((k) => k !== key);
  if (on && isFavouriteKey(key)) keys.push(key);
  return withKeys(out, list, keys);
}

/**
 * Phase 220: the lists whose favourites are pinned as quick links (the reference's "Pinning will
 * show the favorites as quick links on the top"), with one list pinned or not. Unknown lists and
 * repeats are dropped.
 */
export function pinnedListsWith(saved: readonly string[] | null | undefined, list: FavouriteList, on: boolean): FavouriteList[] {
  const lists = [...new Set((saved ?? []).filter(isFavouriteList))].filter((l) => l !== list);
  if (on) lists.push(list);
  return lists;
}

/** Phase 219: the stored favourites with one moved a place up (-1) or down (1); at either end it stays. */
export function withFavouriteMoved(saved: unknown, list: FavouriteList, key: string, by: -1 | 1): Stored {
  const out = cleaned(saved);
  const keys = [...(out[list] ?? [])];
  const at = keys.indexOf(key);
  const to = at + by;
  if (at < 0 || to < 0 || to >= keys.length) return out;
  [keys[at], keys[to]] = [keys[to], keys[at]];
  return withKeys(out, list, keys);
}
