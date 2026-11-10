// Project roles' access grid (Setup > Project management > Project roles): what a role's
// holders may do with a project, its milestones and its tasks. Pure: no database access.

export const PROJECT_AREAS = [
  { key: "projects", label: "Projects" },
  { key: "milestones", label: "Milestones" },
  { key: "tasks", label: "Tasks" },
] as const;
export type ProjectArea = (typeof PROJECT_AREAS)[number]["key"];

export const PROJECT_OPS = [
  { key: "full", label: "Full control" },
  { key: "view", label: "View" },
  { key: "add", label: "Add" },
  { key: "edit", label: "Edit" },
  { key: "delete", label: "Delete" },
] as const;
export type ProjectOp = (typeof PROJECT_OPS)[number]["key"];

export type Ops = Record<ProjectOp, boolean>;
export type RolePermissions = Record<ProjectArea, Ops>;

const none = (): Ops => ({ full: false, view: false, add: false, edit: false, delete: false });
const all = (): Ops => ({ full: true, view: true, add: true, edit: true, delete: true });
export const NO_PERMISSIONS: RolePermissions = { projects: none(), milestones: none(), tasks: none() };
export const FULL_PERMISSIONS: RolePermissions = { projects: all(), milestones: all(), tasks: all() };

/** One area's grants made consistent: full control means every operation, and any operation means view. */
function tidy(o: Partial<Record<ProjectOp, unknown>> | undefined): Ops {
  const v = (k: ProjectOp) => o?.[k] === true;
  if (v("full")) return all();
  const ops = { full: false, view: v("view"), add: v("add"), edit: v("edit"), delete: v("delete") };
  if (ops.add || ops.edit || ops.delete) ops.view = true;
  if (ops.view && ops.add && ops.edit && ops.delete) ops.full = true;
  return ops;
}

/** A role's stored grid (JSON) as a complete, consistent set of grants. */
export function normalizePermissions(raw: unknown): RolePermissions {
  const r = raw && typeof raw === "object" ? (raw as Record<string, Partial<Record<ProjectOp, unknown>>>) : {};
  return { projects: tidy(r.projects), milestones: tidy(r.milestones), tasks: tidy(r.tasks) };
}

/** Everything any of the grids grants. */
export function mergePermissions(list: unknown[]): RolePermissions {
  const out = { projects: none(), milestones: none(), tasks: none() };
  for (const p of list.map(normalizePermissions)) {
    for (const { key: area } of PROJECT_AREAS) for (const { key: op } of PROJECT_OPS) out[area][op] ||= p[area][op];
  }
  return out;
}

/** The grid posted by the role form: checkboxes named "<area>.<op>". */
export function permissionsFromForm(formData: FormData): RolePermissions {
  const raw: Record<string, Record<string, boolean>> = {};
  for (const { key: area } of PROJECT_AREAS) {
    raw[area] = {};
    for (const { key: op } of PROJECT_OPS) raw[area][op] = formData.get(`${area}.${op}`) === "on";
  }
  return normalizePermissions(raw);
}

export const PROJECT_VISIBILITY = [
  { value: "ALL_PROJECTS", label: "All projects", hint: "Every project, whether or not they are a member." },
  { value: "PROJECTS", label: "Associated projects", hint: "The projects they are a member of, in full." },
  { value: "MILESTONES", label: "Associated milestones", hint: "In their projects, the milestones they own and those milestones' tasks." },
  { value: "TASKS", label: "Associated tasks", hint: "In their projects, the tasks they own." },
] as const;
export type ProjectVisibilityKey = (typeof PROJECT_VISIBILITY)[number]["value"];
