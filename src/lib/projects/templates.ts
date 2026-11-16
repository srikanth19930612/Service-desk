// Project templates: defaults, milestones and tasks. Dates are offsets in days from the
// project's start; a project without a start date gets the milestones and tasks undated.
// Phase 186: a task may name its owner (a member of the template, by user id) and the tasks it
// waits on (`after`: their positions in the template's task list, so two tasks may share a title).
// Pure: no database access.

export type TemplateMilestone = { title: string; offsetDays: number | null };
export type TemplateTask = {
  title: string;
  milestone: string | null;
  startOffsetDays: number | null;
  durationDays: number | null;
  estimatedHours: number | null;
  /** A template member's user id. */
  owner: string | null;
  /** Positions in the task list of the tasks this one waits on. */
  after: number[];
};
export type ProjectTemplateDefaults = { title?: string; description?: string; estimatedHours?: number };
/** A template member as the tasks box refers to them: by email, or by name when no one else has it. */
export type TemplatePerson = { id: string; name: string; email: string };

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
  const rows = json.filter((t) => t && typeof t.title === "string" && t.title.trim());
  const tasks = rows.map((t, i) => ({
    title: t.title.trim(),
    milestone: typeof t.milestone === "string" && t.milestone.trim() ? t.milestone.trim() : null,
    startOffsetDays: int(t.startOffsetDays, 0, 3650),
    durationDays: int(t.durationDays, 0, 3650),
    estimatedHours: int(t.estimatedHours, 0, 100_000),
    owner: typeof t.owner === "string" && t.owner.trim() ? t.owner.trim() : null,
    // Only other tasks of this list, once each.
    after: Array.isArray(t.after) ? [...new Set<number>(t.after.filter((j: unknown) => int(j, 0, rows.length - 1) !== null && j !== i))] : [],
  }));
  // Stored waits that loop (written by hand) are dropped rather than trusted.
  return dependencyLoop(tasks.map((t) => t.after)) ? tasks.map((t) => ({ ...t, after: [] })) : tasks;
}

/**
 * The tasks that would wait on each other, as positions in the list (the first loop found), or
 * null when there is none. `after[i]` lists the tasks task i waits on.
 */
export function dependencyLoop(after: number[][]): number[] | null {
  const state = new Array<0 | 1 | 2>(after.length).fill(0); // unvisited, on the path, done
  const path: number[] = [];
  const visit = (i: number): number[] | null => {
    state[i] = 1;
    path.push(i);
    for (const j of after[i] ?? []) {
      if (state[j] === 1) return path.slice(path.indexOf(j));
      if (state[j] === 0) {
        const loop = visit(j);
        if (loop) return loop;
      }
    }
    path.pop();
    state[i] = 2;
    return null;
  };
  for (let i = 0; i < after.length; i++) {
    if (state[i] === 0) {
      const loop = visit(i);
      if (loop) return loop;
    }
  }
  return null;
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

/** The template member a tasks line names: by email, or by name when only one member has it. */
function personNamed(people: TemplatePerson[], text: string) {
  const t = text.toLowerCase();
  const byEmail = people.find((p) => p.email.toLowerCase() === t);
  if (byEmail) return byEmail;
  const byName = people.filter((p) => p.name.toLowerCase() === t);
  return byName.length === 1 ? byName[0] : null;
}

/**
 * Tasks from the admin form, one per line: "Title; milestone; start day; days; hours; owner".
 * The owner is a member of the template (`people`), by email or name. The waits come from
 * readDependencies.
 */
export function readTasks(text: string, milestones: TemplateMilestone[], people: TemplatePerson[] = []): { tasks: TemplateTask[]; lines: number[]; error?: string } {
  const tasks: TemplateTask[] = [];
  /** Each task's line in the box, blank lines counted, for "#n" in the dependencies box. */
  const lines: number[] = [];
  const names = new Map(milestones.map((m) => [m.title.toLowerCase(), m.title]));
  for (const [k, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    const [title, milestone, start, duration, hours, ownerText] = line.split(";").map(cell);
    if (!title) return { tasks, lines, error: `A task needs a title ("${line}").` };
    const ms = milestone ? names.get(milestone.toLowerCase()) : null;
    if (milestone && !ms) return { tasks, lines, error: `There is no milestone "${milestone}" ("${line}").` };
    const s = num(start, "The start day", line, 3650);
    const d = num(duration, "The length", line, 3650);
    const h = num(hours, "The hours", line, 100_000);
    const error = s.error ?? d.error ?? h.error;
    if (error) return { tasks, lines, error };
    const owner = ownerText ? personNamed(people, ownerText) : null;
    if (ownerText && !owner) {
      return {
        tasks,
        lines,
        error: people.length
          ? `"${ownerText}" is not a member of this template: a task's owner is one of its members ("${line}").`
          : `"${ownerText}" is not a member of this template. Save the template, add its members under Members, then name the owners ("${line}").`,
      };
    }
    tasks.push({ title: title.slice(0, 200), milestone: ms ?? null, startOffsetDays: s.value, durationDays: d.value, estimatedHours: h.value, owner: owner?.id ?? null, after: [] });
    lines.push(k + 1);
  }
  return tasks.length > MAX_ROWS ? { tasks, lines, error: `Up to ${MAX_ROWS} tasks.` } : { tasks, lines };
}

/**
 * How the dependencies box names a task: by its title, or by "#n" (its line in the tasks box)
 * when another task has the same title, or when the title itself reads like "#n".
 */
const refOf = (tasks: TemplateTask[], lines: number[]) => (i: number) =>
  /^#\d+$/.test(tasks[i].title) || tasks.filter((t) => t.title.toLowerCase() === tasks[i].title.toLowerCase()).length > 1 ? `#${lines[i]}` : tasks[i].title;

/**
 * Which task waits on which, one per line: "Task; the task it waits on". A task is named by its
 * title, or by "#n", its line in the tasks box (`lines`, from readTasks: blank lines count).
 * Refuses unknown and shared titles, empty lines, a task waiting on itself, more than two names
 * on a line, and tasks that would wait on each other. Returns the tasks with `after` filled in.
 */
export function readDependencies(text: string, tasks: TemplateTask[], lines: number[] = tasks.map((_, i) => i + 1)): { tasks: TemplateTask[]; error?: string } {
  const after = tasks.map(() => new Set<number>());
  const ref = refOf(tasks, lines);
  const find = (name: string, line: string): { i?: number; error?: string } => {
    const n = /^#(\d+)$/.exec(name);
    if (n) {
      const i = lines.indexOf(Number(n[1]));
      if (i >= 0) return { i };
      return { error: Number(n[1]) >= 1 && Number(n[1]) < (lines.at(-1) ?? 0) ? `Line ${n[1]} of the tasks box is empty ("${line}").` : `There is no task on line ${n[1]} of the tasks box ("${line}").` };
    }
    const hits = tasks.flatMap((t, i) => (t.title.toLowerCase() === name.toLowerCase() ? [i] : []));
    if (!hits.length) return { error: `There is no task "${name}" ("${line}").` };
    if (hits.length > 1) return { error: `${hits.length} tasks are called "${name}": name it by its line in the tasks box, e.g. "#${lines[hits[0]]}" ("${line}").` };
    return { i: hits[0] };
  };
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const parts = line.split(";").map(cell);
    const [taskText, waitsOnText] = parts;
    if (!taskText || !waitsOnText || parts.slice(2).some(Boolean)) return { tasks, error: `Write "task; the task it waits on", one wait per line ("${line}").` };
    const a = find(taskText, line);
    if (a.error) return { tasks, error: a.error };
    const b = find(waitsOnText, line);
    if (b.error) return { tasks, error: b.error };
    if (a.i === b.i) return { tasks, error: `A task cannot wait on itself ("${line}").` };
    after[a.i!].add(b.i!);
  }
  const lists = after.map((s) => [...s]);
  const loop = dependencyLoop(lists);
  if (loop) return { tasks, error: `These tasks would wait on each other: ${loop.map(ref).join(", ")}.` };
  return { tasks: tasks.map((t, i) => ({ ...t, after: lists[i] })) };
}

export const milestonesAsText = (ms: TemplateMilestone[]) => ms.map((m) => [m.title, m.offsetDays ?? ""].join("; ").replace(/; $/, "")).join("\n");
/** The tasks box; the owner by email (`emailOf` answers for the template's members). */
export const tasksAsText = (ts: TemplateTask[], emailOf: (userId: string) => string | undefined = () => undefined) =>
  ts
    .map((t) => [t.title, t.milestone ?? "", t.startOffsetDays ?? "", t.durationDays ?? "", t.estimatedHours ?? "", (t.owner && emailOf(t.owner)) ?? ""].join("; ").replace(/(; )+$/, ""))
    .join("\n");
/** The dependencies box: "task; the task it waits on", one wait per line (the tasks box shows no blank lines). */
export const dependenciesAsText = (ts: TemplateTask[]) => {
  const ref = refOf(
    ts,
    ts.map((_, i) => i + 1),
  );
  return ts.flatMap((t, i) => t.after.map((j) => `${ref(i)}; ${ref(j)}`)).join("\n");
};

/** The template's milestones, tasks and waits in the shape of the Task Dependency diagram (ids "m0", "t0" ...). */
export function templateGraphInput(ms: TemplateMilestone[], ts: TemplateTask[]) {
  const milestoneId = new Map(ms.map((m, i) => [m.title, `m${i}`]));
  return {
    milestones: ms.map((m, i) => ({ id: `m${i}`, title: m.title, done: false })),
    tasks: ts.map((t, i) => ({ id: `t${i}`, title: t.title, milestoneId: t.milestone ? (milestoneId.get(t.milestone) ?? null) : null, done: false, sortOrder: i })),
    links: ts.flatMap((t, i) => t.after.map((j) => ({ taskId: `t${i}`, dependsOnId: `t${j}` }))),
  };
}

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
