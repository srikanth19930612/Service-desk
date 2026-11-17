// Phase 218: the reference's favourite views. A star on a view in a list's view menu adds it to the
// person's Favourites at the top of the menu (a built-in view by its key, a custom view as
// `cv:<id>`); the star again, or the cross in Favourites, takes it off. Kept per person and per list
// on their user record. Pure.
import { isViewModule, type ViewModule } from "@/lib/custom-view-catalogues";

export type FavouriteList = ViewModule;
export const isFavouriteList = isViewModule;

/** A favourite's key: a built-in view's key, or a custom view's id behind `cv:`. */
const KEY = /^(?:[a-zA-Z][a-zA-Z0-9]{0,29}|cv:[a-z0-9]{10,40})$/;
export const isFavouriteKey = (v: unknown): v is string => typeof v === "string" && KEY.test(v);
export const customViewKey = (id: string) => `cv:${id}`;

/** Favourites a list keeps at most. */
export const MAX_FAVOURITES = 20;

/** The stored favourites, keeping known lists and well-formed keys, once each. */
function cleaned(saved: unknown): Partial<Record<FavouriteList, string[]>> {
  const out: Partial<Record<FavouriteList, string[]>> = {};
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return out;
  for (const [k, v] of Object.entries(saved)) {
    if (!isFavouriteList(k) || !Array.isArray(v)) continue;
    const keys = [...new Set(v.filter(isFavouriteKey))].slice(0, MAX_FAVOURITES);
    if (keys.length) out[k] = keys;
  }
  return out;
}

/** This person's favourites on a list, in the order they starred them. */
export function favouritesFor(saved: unknown, list: FavouriteList): string[] {
  return cleaned(saved)[list] ?? [];
}

/** The stored favourites with one view starred or not; the newest star goes last, up to MAX_FAVOURITES. */
export function withFavourite(saved: unknown, list: FavouriteList, key: string, on: boolean): Partial<Record<FavouriteList, string[]>> {
  const out = cleaned(saved);
  const keys = (out[list] ?? []).filter((k) => k !== key);
  if (on && isFavouriteKey(key)) keys.push(key);
  if (keys.length) out[list] = keys.slice(-MAX_FAVOURITES);
  else delete out[list];
  return out;
}
