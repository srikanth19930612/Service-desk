// Phase 291: the condition editor offers active values only. A condition naming a status, category,
// group (or any other listed value) switched off since showed nothing picked, and picking anything in
// that box dropped the old value without a word. The editor's lists now carry the values the stored
// conditions already name, marked "(inactive)", so they show and stay picked until someone unpicks them.
import { db } from "@/lib/db";
import { choiceLabel } from "@/lib/kept-choices";
import { CRITERIA_FIELDS, type Criteria, type CriteriaField } from "./criteria";

type Option = { value: string; label: string };
type Named = { id: string; name: string; isActive: boolean };

/** The lists whose values can be switched off, and how to read the ones a condition names. */
const READERS: Record<string, (ids: string[]) => Promise<Named[]>> = {
  site: (ids) => db.site.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
  customer: (ids) => db.customer.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
  // A cancelled contract is "switched off": it stays named in a condition, marked as such.
  serviceContract: async (ids) => (await db.serviceContract.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, canceledAt: true } })).map((c) => ({ id: c.id, name: c.name, isActive: !c.canceledAt })),
  group: (ids) => db.technicianGroup.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
  technician: (ids) => db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
  status: (ids) => db.status.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
  priority: (ids) => db.priority.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
  impact: (ids) => db.impact.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
  urgency: (ids) => db.urgency.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
  level: (ids) => db.level.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
  mode: (ids) => db.mode.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
  requestType: (ids) => db.requestType.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
  category: (ids) => db.category.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
  subCategory: (ids) => db.subCategory.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
  item: (ids) => db.item.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
  template: (ids) => db.requestTemplate.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
};

/**
 * For each list, the values the conditions name that the list does not offer. Only lists that can be
 * read back are returned; a value nobody can read (removed) is left to the editor. Pure.
 */
export function unlistedChoices(options: Record<string, Option[] | undefined>, criteria: readonly (Criteria | null | undefined)[]): Record<string, string[]> {
  const out: Record<string, Set<string>> = {};
  for (const c of criteria) {
    for (const cond of c?.conditions ?? []) {
      const meta = CRITERIA_FIELDS[cond.field as CriteriaField] as { source?: string } | undefined;
      const source = meta?.source;
      if (!source || !(source in READERS)) continue;
      const values = Array.isArray(cond.value) ? cond.value : typeof cond.value === "string" ? [cond.value] : [];
      const listed = new Set((options[source] ?? []).map((o) => o.value));
      for (const v of values) if (v && !listed.has(v)) (out[source] ??= new Set()).add(v);
    }
  }
  return Object.fromEntries(Object.entries(out).map(([k, s]) => [k, [...s]]));
}

/** The options with the values the conditions already name added at the end of their lists, marked. */
export async function withChosenValues<O extends Record<string, Option[]>>(options: O, ...criteria: (Criteria | null | undefined)[]): Promise<O> {
  return withListedValues(options, unlistedChoices(options, criteria));
}

/**
 * The options with the given values (per list: "group", "status"...) added at the end of their lists,
 * marked when switched off. Values already listed, lists that cannot be read back and values nobody
 * can read (removed) are left as they are (Phase 292: a custom action's and a rule's own choices).
 */
export async function withListedValues<O extends Record<string, Option[]>>(options: O, chosen: Record<string, readonly string[]>): Promise<O> {
  const missing: Record<string, string[]> = {};
  for (const [source, values] of Object.entries(chosen)) {
    if (!(source in READERS)) continue;
    const listed = new Set((options[source] ?? []).map((o) => o.value));
    const want = [...new Set(values)].filter((v) => v && !listed.has(v));
    if (want.length) missing[source] = want;
  }
  const sources = Object.keys(missing);
  if (!sources.length) return options;
  const found = await Promise.all(sources.map((s) => READERS[s](missing[s])));
  const next: Record<string, Option[]> = { ...options };
  sources.forEach((s, i) => {
    const rows = [...found[i]].sort((a, b) => a.name.localeCompare(b.name));
    next[s] = [...(options[s] ?? []), ...rows.map((r) => ({ value: r.id, label: choiceLabel(r.name, r.isActive) }))];
  });
  return next as O;
}
