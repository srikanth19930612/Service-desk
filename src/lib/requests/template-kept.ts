// Phase 287: a request template's page lists only active additional fields, both in the field settings
// (hidden, mandatory) and in the two layout designers. Saving rebuilt the settings and layouts from
// what the page listed, so a field switched off lost its settings and its place in the layouts, and
// came back with neither when switched on again. The save now carries over what the page did not list.
// Pure.
import type { FieldConfig } from "./form-fields";

type Layout = { sections: { title: string; left: string[]; right: string[] }[] };

const CF = "cf.";

/** The field settings to store: those posted, and the stored ones of additional fields the page did not list. */
export function withUnlistedFieldConfig(posted: FieldConfig, stored: FieldConfig, listedCustomKeys: readonly string[]): FieldConfig {
  const listed = new Set(listedCustomKeys.map((k) => `${CF}${k}`));
  const kept = Object.fromEntries(Object.entries(stored).filter(([key]) => key.startsWith(CF) && !listed.has(key)));
  return { ...kept, ...posted };
}

/**
 * A layout to store with the stored layout's placements of additional fields the page did not list
 * put back in the same section and column, at the same place where it can be (sections it lacks are
 * added, untitled). `saved` is the layout the page posted (the template's standard one when it asked
 * for none); null when nothing is to be put back and the page asked for none.
 */
export function withUnlistedPlacements<L extends Layout>(saved: L | null, standard: L, stored: L | null, listedCustomKeys: readonly string[]): L | null {
  const listed = new Set(listedCustomKeys.map((k) => `${CF}${k}`));
  const unlisted = (stored?.sections ?? []).flatMap((s, si) =>
    (["left", "right"] as const).flatMap((column) => s[column].flatMap((k, i) => (k.startsWith(CF) && !listed.has(k) ? [{ k, si, column, i }] : []))),
  );
  if (!unlisted.length) return saved;
  const base = structuredClone(saved ?? standard);
  const placed = new Set(base.sections.flatMap((s) => [...s.left, ...s.right]));
  for (const u of unlisted) {
    if (placed.has(u.k)) continue;
    while (base.sections.length <= u.si) base.sections.push({ title: "", left: [], right: [] });
    const list = base.sections[u.si][u.column];
    list.splice(Math.min(u.i, list.length), 0, u.k);
    placed.add(u.k);
  }
  return base;
}
