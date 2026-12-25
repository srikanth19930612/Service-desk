// Phase 386: cross-filtering. A number on the dashboard that counts one priority or one
// technician's requests can narrow the whole dashboard to them ("Filter the dashboard by this" in
// its pop-up). These are the two filters every Helpdesk number and the request list share, so the
// dashboard's links keep exactly what they count. Pure, for the pop-up, the dashboard page and tests.

/** The dashboard filters a number can set, with the request list's own parameter names. */
export const CROSS_KEYS = ["priority", "technician"] as const;
export type CrossKey = (typeof CROSS_KEYS)[number];
export type CrossFilter = { key: CrossKey; value: string };

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * What a request-list link would filter the dashboard by: one priority or one technician
 * ("none": without one), and nothing else that narrows; else null. The dashboard's own site,
 * group and filters already set, the view and the pinned time are not counted.
 */
export function crossFilterOf(href: string, already: Partial<Record<CrossKey, string>> = {}): CrossFilter | null {
  const q = href.indexOf("?");
  if (!href.startsWith("/requests") || q < 0) return null;
  const p = new URLSearchParams(href.slice(q + 1));
  const ignored = new Set(["view", "site", "group", "range"]);
  const found: CrossFilter[] = [];
  for (const [k, v] of p) {
    if (ignored.has(k)) continue;
    if ((CROSS_KEYS as readonly string[]).includes(k) && ID.test(v)) {
      if (already[k as CrossKey] !== v) found.push({ key: k as CrossKey, value: v });
      continue;
    }
    return null; // narrowed by something the dashboard cannot filter by (a day, a mode, a band)
  }
  // Only views that are a plain slice of the open requests can become a dashboard filter.
  const view = p.get("view") ?? "open";
  if (!["open", "all"].includes(view)) return null;
  return found.length === 1 ? found[0] : null;
}

/** The cross-filters in the dashboard address, well-formed only. */
export function crossFiltersIn(sp: Record<string, unknown>): Partial<Record<CrossKey, string>> {
  const out: Partial<Record<CrossKey, string>> = {};
  for (const k of CROSS_KEYS) {
    const v = sp[k];
    if (typeof v === "string" && ID.test(v)) out[k] = v;
  }
  return out;
}
