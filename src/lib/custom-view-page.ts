// What a list page needs for custom views: the views the person sees, the one open (saved, or
// applied without saving), its filter, and the builder's columns. Server only.
import { builderFields, catalogueOf, customKindsOf, type ViewModule } from "@/lib/custom-view-fields";
import { listCustomViews } from "@/lib/custom-views";
import { workedMatches } from "@/lib/custom-view-worked";
import { firstWeekday } from "@/lib/instance";
import { CRITERIA_PARAM, criteriaParam, parseCriteria, type Criteria, type Where } from "@/lib/record-criteria";
import { criteriaWhere } from "@/lib/record-criteria-where";
import { appTimeZone } from "@/lib/time";

type Params = Record<string, string | string[] | undefined>;

export async function customViewState(module: ViewModule, userId: string, sp: Params, now = new Date()) {
  const savedId = typeof sp.saved === "string" ? sp.saved : "";
  const applied = typeof sp[CRITERIA_PARAM] === "string" ? (sp[CRITERIA_PARAM] as string) : "";
  const [views, custom, fields, first] = await Promise.all([listCustomViews(userId, module), customKindsOf(module), builderFields(module), firstWeekday()]);
  // The person's own views and everyone's public ones; anything else reads as gone.
  const saved = savedId ? (views.find((v) => v.id === savedId) ?? null) : null;
  const raw = saved ? saved.criteria : applied;
  const parsed = raw ? parseCriteria(raw, catalogueOf(module), custom) : null;
  const criteria: Criteria | null = parsed?.criteria ?? null;
  const active = Boolean(saved || criteria?.conditions.length);
  // Phase 226: conditions on numbers worked out per record (a purchase order's totals) first.
  const worked = active && criteria ? await workedMatches(criteria.conditions, catalogueOf(module)) : undefined;
  const where: Where | null = active && criteria ? criteriaWhere(criteria, catalogueOf(module), { now, zone: appTimeZone(), firstWeekday: first }, custom, worked) : null;
  const keep: Record<string, string> = saved ? { saved: saved.id } : active && criteria ? { [CRITERIA_PARAM]: criteriaParam(criteria) } : {};
  return {
    views,
    saved,
    /** A saved view was asked for that the person cannot open (deleted, or someone's private view). */
    missing: Boolean(savedId && !saved),
    criteria,
    /** Conditions left out because they no longer apply (a removed additional field, a broken value). */
    dropped: parsed?.dropped ?? 0,
    active,
    where,
    /** The address parameters that keep this view open across layouts, pages and searches. */
    keep,
    /** The person's own saved view, opened for editing. */
    editing: Boolean(saved?.mine && sp.edit === "1"),
    fields,
  };
}
