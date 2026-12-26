// Phase 490: choices that follow the request's category. An additional pick list (a make, say) may
// keep, for each category, which of its options it offers and in what order; and an item may be
// offered on incidents only or on service requests only. Pure: the form in the browser and the
// request service narrow the lists with the same functions.
import { parseOptions, type CustomOption } from "./custom-fields";

/** { [categoryId]: option keys, in the order they are offered }. */
export type CategoryChoices = Record<string, string[]>;

/** What a field stores: null when its choices do not follow the category. */
export function parseCategoryChoices(json: unknown): CategoryChoices | null {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  return Object.fromEntries(
    Object.entries(json as Record<string, unknown>).map(([id, keys]) => [id, Array.isArray(keys) ? [...new Set(keys.filter((k): k is string => typeof k === "string"))] : []]),
  );
}

type ChoiceDef = { options: unknown; categoryChoices?: unknown };

/**
 * The options a field offers for a category: all of them when it does not follow the category, else
 * the category's own, in its order (none without a category, or for one without a list). A key the
 * field no longer has is passed over.
 */
export function choicesFor(def: ChoiceDef, categoryId: string | null | undefined): CustomOption[] {
  const all = parseOptions(def.options);
  const byCategory = parseCategoryChoices(def.categoryChoices);
  if (!byCategory) return all;
  const keys = categoryId && Object.hasOwn(byCategory, categoryId) ? byCategory[categoryId] : [];
  return keys.flatMap((k) => all.find((o) => o.key === k) ?? []);
}

export type RequestKindName = "INCIDENT" | "SERVICE_REQUEST";

/** Whether an item is offered on a request of this kind (an item of no kind is offered on both). */
export const itemFits = (item: { kind?: RequestKindName | null }, kind: RequestKindName | undefined) => !kind || !item.kind || item.kind === kind;

/** What requesters read for the item: what is wrong, or what they ask for. */
export const requesterItemLabel = (kind: string | undefined) => (kind === "INCIDENT" ? "Issue type" : kind === "SERVICE_REQUEST" ? "Requested service" : "Item");

type Choice = { value: string; label: string; parent?: string };

/**
 * Lists of sub categories or items shown without their parent beside them (conditions, rule
 * actions): the entries whose name is used more than once say where they belong, e.g.
 * "Other issue (Email > Mailbox)". The rest keep their name.
 */
export function withParentNames(options: Record<string, Choice[] | undefined>, source: "subCategory" | "item"): Choice[] {
  const list = options[source] ?? [];
  const uses = new Map<string, number>();
  for (const o of list) uses.set(o.label, (uses.get(o.label) ?? 0) + 1);
  if (![...uses.values()].some((n) => n > 1)) return list;
  const categories = new Map((options.category ?? []).map((c) => [c.value, c.label]));
  const subs = new Map((options.subCategory ?? []).map((s) => [s.value, s]));
  const path = (o: Choice) => {
    if (source === "subCategory") return o.parent ? categories.get(o.parent) : undefined;
    const sub = o.parent ? subs.get(o.parent) : undefined;
    return sub ? [sub.parent ? categories.get(sub.parent) : undefined, sub.label].filter(Boolean).join(" > ") : undefined;
  };
  return list.map((o) => {
    const at = (uses.get(o.label) ?? 0) > 1 ? path(o) : undefined;
    return at ? { ...o, label: `${o.label} (${at})` } : o;
  });
}
