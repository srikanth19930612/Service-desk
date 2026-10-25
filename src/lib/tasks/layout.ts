// Task layouts (the reference's Task Template & Layout > Task Layout): the task form's fields
// arranged in sections. A task created from a template uses the template's layout, any other
// task the default one. Pure: the forms, the Setup page and the tests share it.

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

/** Up to four sections, as the layout page offers; empty ones are not shown. */
export const MAX_SECTIONS = 4;

export type TaskLayoutSection = { title: string; fields: TaskFieldKey[] };
export type TaskLayoutShape = { sections: TaskLayoutSection[] };

const KEYS = TASK_LAYOUT_FIELDS.map(([k]) => k) as TaskFieldKey[];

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
  const seen = new Set<TaskFieldKey>(["title"]);
  const sections = ((json as { sections: unknown[] }).sections.slice(0, MAX_SECTIONS) as unknown[]).map((s) => {
    const raw = s && typeof s === "object" ? (s as { title?: unknown; fields?: unknown }) : {};
    const fields: TaskFieldKey[] = [];
    for (const f of Array.isArray(raw.fields) ? raw.fields : []) {
      if (typeof f === "string" && KEYS.includes(f as TaskFieldKey) && !seen.has(f as TaskFieldKey)) {
        seen.add(f as TaskFieldKey);
        fields.push(f as TaskFieldKey);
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
 * empty for not shown), "order_<key>" its place in it, "title_<n>" each section's title.
 */
export function taskLayoutFromForm(get: (name: string) => string | null): TaskLayoutShape {
  const sections: TaskLayoutSection[] = Array.from({ length: MAX_SECTIONS }, (_, i) => ({ title: (get(`title_${i + 1}`) ?? "").trim(), fields: [] }));
  const placed = KEYS.map((k, i) => ({ k, i, s: Number(get(`section_${k}`)), n: Number(get(`order_${k}`) || NaN) }))
    .filter((x) => x.k === "title" || (Number.isInteger(x.s) && x.s >= 1 && x.s <= MAX_SECTIONS))
    .sort((a, b) => (Number.isFinite(a.n) ? a.n : 999) - (Number.isFinite(b.n) ? b.n : 999) || a.i - b.i);
  for (const p of placed) sections[(p.k === "title" ? 1 : p.s) - 1].fields.push(p.k);
  // Trailing empty sections are dropped; an empty one in between is kept so numbering holds.
  while (sections.length > 1 && !sections[sections.length - 1].fields.length) sections.pop();
  return parseTaskLayout({ sections })!;
}
