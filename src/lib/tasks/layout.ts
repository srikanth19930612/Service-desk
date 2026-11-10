// Task layouts (the reference's Task Template & Layout > Task Layout): the task form's fields
// arranged in sections. A task created from a template uses the template's layout, any other
// task the default one. An additional field ("cf.<key>") may be placed on its own; the ones not
// placed stay together in the Additional fields block. Pure: the forms, the Setup page and the
// tests share it.

import { customProperty, isCustomProperty, type CustomPropertyKey } from "@/lib/custom-property";

/** The fields a task form can show, and their names on the layout page. */
export const TASK_LAYOUT_FIELDS = [
  ["title", "Title"],
  ["ownerId", "Owner"],
  ["taskTypeId", "Task type"],
  ["dueAt", "Due"],
  ["description", "Description"],
  ["priorityId", "Priority"],
  ["groupId", "Group"],
  ["scheduledStart", "Scheduled start"],
  ["scheduledEnd", "Scheduled end"],
  ["actualStart", "Actual start"],
  ["actualEnd", "Actual end"],
  ["effort", "Estimated effort"],
  ["percentComplete", "% completed"],
  ["additionalCost", "Additional cost"],
  ["notifyBefore", "Notify before scheduled start"],
  ["notifyBeforeEnd", "Notify before scheduled end"],
  ["additional", "Additional fields (all of them, as one block)"],
] as const;
export type TaskFieldKey = (typeof TASK_LAYOUT_FIELDS)[number][0];
/** A field on a task form: a built-in one or an additional field placed on its own. */
export type TaskField = TaskFieldKey | CustomPropertyKey;

/** Up to four sections, as the layout page offers; empty ones are not shown. */
export const MAX_SECTIONS = 4;

export type TaskLayoutSection = { title: string; fields: TaskField[] };
export type TaskLayoutShape = { sections: TaskLayoutSection[] };

const KEYS = TASK_LAYOUT_FIELDS.map(([k]) => k) as TaskFieldKey[];

/** The additional fields a layout places on their own. */
export const taskPlacedCustomKeys = (layout: TaskLayoutShape) => layout.sections.flatMap((s) => s.fields).filter(isCustomProperty).map((k) => k.slice(3));

/** The additional fields that stay in the block: those the layout does not place on their own. */
export const taskFieldsInBlock = <D extends { key: string }>(defs: D[], layout: TaskLayoutShape) => {
  const placed = new Set(taskPlacedCustomKeys(layout));
  return defs.filter((d) => !placed.has(d.key));
};

/**
 * The task forms as they always were: the main fields, then the rest (under "More details" on
 * the add forms), then the additional fields.
 */
export const DEFAULT_TASK_LAYOUT: TaskLayoutShape = {
  sections: [
    { title: "", fields: ["title", "ownerId", "taskTypeId", "dueAt", "description"] },
    {
      title: "",
      fields: ["priorityId", "groupId", "scheduledStart", "scheduledEnd", "actualStart", "actualEnd", "effort", "percentComplete", "additionalCost", "notifyBefore", "notifyBeforeEnd"],
    },
    { title: "", fields: ["additional"] },
  ],
};

/** A stored layout made whole: known fields once each, Title always first, at most four sections. */
export function parseTaskLayout(json: unknown): TaskLayoutShape | null {
  if (!json || typeof json !== "object" || !Array.isArray((json as { sections?: unknown }).sections)) return null;
  const seen = new Set<TaskField>(["title"]);
  const sections = ((json as { sections: unknown[] }).sections.slice(0, MAX_SECTIONS) as unknown[]).map((s) => {
    const raw = s && typeof s === "object" ? (s as { title?: unknown; fields?: unknown }) : {};
    const fields: TaskField[] = [];
    for (const f of Array.isArray(raw.fields) ? raw.fields : []) {
      if ((KEYS.includes(f as TaskFieldKey) || isCustomProperty(f)) && !seen.has(f as TaskField)) {
        seen.add(f as TaskField);
        fields.push(f as TaskField);
      }
    }
    return { title: typeof raw.title === "string" ? raw.title.trim().slice(0, 80) : "", fields };
  });
  if (!sections.length) sections.push({ title: "", fields: [] });
  sections[0].fields.unshift("title");
  return { sections };
}

/** The fields a layout shows, in order. */
export const fieldsOf = (layout: TaskLayoutShape) => layout.sections.flatMap((s) => s.fields);

/**
 * The layout from the Setup form: "section_<key>" is the section a field goes in (1 to 4, or
 * empty for not shown; for an additional field, empty leaves it in the block), "order_<key>"
 * its place in it, "title_<n>" each section's title. `customKeys` are the additional fields
 * the page listed.
 */
export function taskLayoutFromForm(get: (name: string) => string | null, customKeys: readonly string[] = []): TaskLayoutShape {
  const sections: TaskLayoutSection[] = Array.from({ length: MAX_SECTIONS }, (_, i) => ({ title: (get(`title_${i + 1}`) ?? "").trim(), fields: [] }));
  const fields: TaskField[] = [...KEYS, ...customKeys.map(customProperty)];
  const placed = fields.map((k, i) => ({ k, i, s: Number(get(`section_${k}`)), n: Number(get(`order_${k}`) || NaN) }))
    .filter((x) => x.k === "title" || (Number.isInteger(x.s) && x.s >= 1 && x.s <= MAX_SECTIONS))
    .sort((a, b) => (Number.isFinite(a.n) ? a.n : 999) - (Number.isFinite(b.n) ? b.n : 999) || a.i - b.i);
  for (const p of placed) sections[(p.k === "title" ? 1 : p.s) - 1].fields.push(p.k);
  // Trailing empty sections are dropped; an empty one in between is kept so numbering holds.
  while (sections.length > 1 && !sections[sections.length - 1].fields.length) sections.pop();
  return parseTaskLayout({ sections })!;
}

/** The name a copy of a layout gets: "<name> copy", then "<name> copy 2" and so on, within 100 characters. */
export function copyLayoutName(name: string, taken: readonly string[]) {
  const lower = new Set(taken.map((t) => t.trim().toLowerCase()));
  const base = `${name.trim().slice(0, 90)} copy`;
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? base : `${base} ${n}`;
    if (!lower.has(candidate.toLowerCase())) return candidate;
  }
}

/**
 * A project task's form shows the layout's fields with its own fields standing in: Due is its
 * due date, Scheduled start its start date, % completed its progress, Estimated effort its
 * estimate in hours. It has no scheduled end, so that field is not shown.
 */
export const PROJECT_TASK_FIELD: Partial<Record<TaskFieldKey, { name: string; label: string }>> = {
  dueAt: { name: "dueDate", label: "Due" },
  scheduledStart: { name: "startDate", label: "Starts" },
  percentComplete: { name: "percent", label: "Done (%)" },
  effort: { name: "estimatedHours", label: "Estimated hours" },
};
const NOT_ON_PROJECT_TASKS: readonly TaskFieldKey[] = ["scheduledEnd"];

/** The layout as a project task's form follows it: the same sections without the fields project tasks lack. */
export function projectTaskLayout(layout: TaskLayoutShape): TaskLayoutShape {
  return { sections: layout.sections.map((s) => ({ ...s, fields: s.fields.filter((f) => !(NOT_ON_PROJECT_TASKS as readonly string[]).includes(f)) })) };
}
