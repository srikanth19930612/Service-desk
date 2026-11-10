// Project templates: defaults, milestones and tasks. Dates are offsets in days from the
// project's start; a project without a start date gets the milestones and tasks undated.
// Pure: no database access.

export type TemplateMilestone = { title: string; offsetDays: number | null };
export type TemplateTask = { title: string; milestone: string | null; startOffsetDays: number | null; durationDays: number | null; estimatedHours: number | null };
export type ProjectTemplateDefaults = { title?: string; description?: string; estimatedHours?: number };

const MAX_ROWS = 100;
const int = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);

export function projectTemplateDefaults(json: unknown): ProjectTemplateDefaults {
  if (!json || typeof json !== "object" || Array.isArray(json)) return {};
  const j = json as Record<string, unknown>;
  return {
    ...(typeof j.title === "string" && j.title.trim() ? { title: j.title } : {}),
    ...(typeof j.description === "string" && j.description.trim() ? { description: j.description } : {}),
    ...(int(j.estimatedHours, 0, 1_000_000) !== null ? { estimatedHours: j.estimatedHours as number } : {}),
  };
}

export function templateMilestones(json: unknown): TemplateMilestone[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((m) => (m && typeof m.title === "string" && m.title.trim() ? [{ title: m.title.trim(), offsetDays: int(m.offsetDays, 0, 3650) }] : []));
}

export function templateTasks(json: unknown): TemplateTask[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((t) =>
    t && typeof t.title === "string" && t.title.trim()
      ? [
          {
            title: t.title.trim(),
            milestone: typeof t.milestone === "string" && t.milestone.trim() ? t.milestone.trim() : null,
            startOffsetDays: int(t.startOffsetDays, 0, 3650),
            durationDays: int(t.durationDays, 0, 3650),
            estimatedHours: int(t.estimatedHours, 0, 100_000),
          },
        ]
      : [],
  );
}

const cell = (s: string | undefined) => (s ?? "").trim();
function num(s: string, label: string, line: string, max: number): { value: number | null; error?: string } {
  if (!s) return { value: null };
  const n = Number(s.replace(/^\+/, ""));
  return Number.isInteger(n) && n >= 0 && n <= max ? { value: n } : { value: null, error: `${label} must be a whole number of days or hours ("${line}").` };
}

/** Milestones from the admin form, one per line: "Title; days after the start". */
export function readMilestones(text: string): { milestones: TemplateMilestone[]; error?: string } {
  const milestones: TemplateMilestone[] = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const [title, offset] = line.split(";").map(cell);
    if (!title) return { milestones, error: `A milestone needs a title ("${line}").` };
    if (milestones.some((m) => m.title.toLowerCase() === title.toLowerCase())) return { milestones, error: `The milestone "${title}" is listed twice.` };
    const o = num(offset, "The day", line, 3650);
    if (o.error) return { milestones, error: o.error };
    milestones.push({ title: title.slice(0, 200), offsetDays: o.value });
  }
  return milestones.length > MAX_ROWS ? { milestones, error: `Up to ${MAX_ROWS} milestones.` } : { milestones };
}

/** Tasks from the admin form, one per line: "Title; milestone; start day; days; hours". */
export function readTasks(text: string, milestones: TemplateMilestone[]): { tasks: TemplateTask[]; error?: string } {
  const tasks: TemplateTask[] = [];
  const names = new Map(milestones.map((m) => [m.title.toLowerCase(), m.title]));
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const [title, milestone, start, duration, hours] = line.split(";").map(cell);
    if (!title) return { tasks, error: `A task needs a title ("${line}").` };
    const ms = milestone ? names.get(milestone.toLowerCase()) : null;
    if (milestone && !ms) return { tasks, error: `There is no milestone "${milestone}" ("${line}").` };
    const s = num(start, "The start day", line, 3650);
    const d = num(duration, "The length", line, 3650);
    const h = num(hours, "The hours", line, 100_000);
    const error = s.error ?? d.error ?? h.error;
    if (error) return { tasks, error };
    tasks.push({ title: title.slice(0, 200), milestone: ms ?? null, startOffsetDays: s.value, durationDays: d.value, estimatedHours: h.value });
  }
  return tasks.length > MAX_ROWS ? { tasks, error: `Up to ${MAX_ROWS} tasks.` } : { tasks };
}

export const milestonesAsText = (ms: TemplateMilestone[]) => ms.map((m) => [m.title, m.offsetDays ?? ""].join("; ").replace(/; $/, "")).join("\n");
export const tasksAsText = (ts: TemplateTask[]) =>
  ts.map((t) => [t.title, t.milestone ?? "", t.startOffsetDays ?? "", t.durationDays ?? "", t.estimatedHours ?? ""].join("; ").replace(/(; )+$/, "")).join("\n");

const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

/** Milestone and task dates for a project starting on `start` (none when it has no start). */
export function planDates(start: Date | null, ms: TemplateMilestone[], ts: TemplateTask[]) {
  return {
    milestones: ms.map((m) => ({ ...m, dueDate: start && m.offsetDays !== null ? addDays(start, m.offsetDays) : null })),
    tasks: ts.map((t) => {
      const startDate = start && t.startOffsetDays !== null ? addDays(start, t.startOffsetDays) : null;
      return { ...t, startDate, dueDate: startDate && t.durationDays !== null ? addDays(startDate, t.durationDays) : null };
    }),
  };
}
