// Phase 177: the reference's Task Dependency view of a project, as a layered diagram. The project
// sits first, its milestones next, then the tasks: a task with preceding tasks comes after them,
// joined by a solid arrow for each one; a task that waits on nothing hangs from its milestone (or
// the project) by a dashed line. Rows are laid out as a tree, a task under the preceding task it
// sits right after (the latest one), so a chain of tasks reads along one line; the other
// preceding tasks are drawn as extra arrows. Pure.

export type GraphTask = { id: string; title: string; milestoneId: string | null; done: boolean; sortOrder?: number };
export type GraphMilestone = { id: string; title: string; done: boolean };
export type GraphLink = { taskId: string; dependsOnId: string };

export type GraphNode = { id: string; kind: "project" | "milestone" | "task"; label: string; done: boolean; col: number; row: number };
/** `member`: a milestone of the project, a task of a milestone (dashed); `dependsOn`: the task `to` waits on `from` (solid). */
export type GraphEdge = { from: string; to: string; kind: "member" | "dependsOn" };
export type Graph = { nodes: GraphNode[]; edges: GraphEdge[]; cols: number; rows: number };

const ROOT = "project";

export function dependencyGraph(project: { title: string; done: boolean }, milestones: GraphMilestone[], tasks: GraphTask[], links: GraphLink[]): Graph {
  const taskIds = new Set(tasks.map((t) => t.id));
  const milestoneIds = new Set(milestones.map((m) => m.id));
  // Only links between tasks shown here (a person may see part of the project), never to itself.
  const preds = new Map<string, string[]>(tasks.map((t) => [t.id, []]));
  for (const l of links) if (taskIds.has(l.taskId) && taskIds.has(l.dependsOnId) && l.taskId !== l.dependsOnId) preds.get(l.taskId)!.push(l.dependsOnId);
  const order = new Map(tasks.map((t, i) => [t.id, i]));
  for (const list of preds.values()) list.sort((a, b) => order.get(a)! - order.get(b)!);

  // Columns: the project 0, milestones 1, a task one past its milestone (or the project), or
  // one past the latest of its preceding tasks. A loop (refused when links are made) is cut.
  const col = new Map<string, number>([[ROOT, 0], ...milestones.map((m) => [m.id, 1] as [string, number])]);
  const visiting = new Set<string>();
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const colOf = (id: string): number => {
    const known = col.get(id);
    if (known !== undefined) return known;
    const t = taskById.get(id)!;
    visiting.add(id);
    const base = t.milestoneId && milestoneIds.has(t.milestoneId) ? 2 : 1;
    const after = preds
      .get(id)!
      .filter((p) => !visiting.has(p))
      .map((p) => colOf(p) + 1);
    visiting.delete(id);
    const c = Math.max(base, ...after);
    col.set(id, c);
    return c;
  };
  for (const t of tasks) colOf(t.id);

  // The tree each row comes from: the preceding task a task sits right after (the latest one),
  // else its milestone, else the project; a milestone's parent is the project.
  const parent = new Map<string, string>();
  for (const m of milestones) parent.set(m.id, ROOT);
  for (const t of tasks) {
    const before = preds
      .get(t.id)!
      .filter((p) => col.get(p)! < col.get(t.id)!)
      .reduce<string | undefined>((best, p) => (best === undefined || col.get(p)! > col.get(best)! ? p : best), undefined);
    parent.set(t.id, before ?? (t.milestoneId && milestoneIds.has(t.milestoneId) ? t.milestoneId : ROOT));
  }
  const children = new Map<string, string[]>();
  for (const id of [...milestones.map((m) => m.id), ...tasks.map((t) => t.id)]) {
    const p = parent.get(id)!;
    children.set(p, [...(children.get(p) ?? []), id]);
  }

  // Leaves take the next row; a parent sits halfway between its first and last child.
  const row = new Map<string, number>();
  let next = 0;
  const place = (id: string): number => {
    const kids = children.get(id) ?? [];
    if (!kids.length) {
      row.set(id, next++);
      return row.get(id)!;
    }
    const rows = kids.map(place);
    const r = (rows[0] + rows[rows.length - 1]) / 2;
    row.set(id, r);
    return r;
  };
  place(ROOT);

  const nodes: GraphNode[] = [
    { id: ROOT, kind: "project", label: project.title, done: project.done, col: 0, row: row.get(ROOT)! },
    ...milestones.map((m): GraphNode => ({ id: m.id, kind: "milestone", label: m.title, done: m.done, col: col.get(m.id)!, row: row.get(m.id)! })),
    ...tasks.map((t): GraphNode => ({ id: t.id, kind: "task", label: t.title, done: t.done, col: col.get(t.id)!, row: row.get(t.id)! })),
  ];
  const edges: GraphEdge[] = [
    ...milestones.map((m): GraphEdge => ({ from: ROOT, to: m.id, kind: "member" })),
    // A task that waits on nothing hangs from its milestone or the project.
    ...tasks.filter((t) => !preds.get(t.id)!.length).map((t): GraphEdge => ({ from: parent.get(t.id)!, to: t.id, kind: "member" })),
    ...tasks.flatMap((t) => preds.get(t.id)!.map((p): GraphEdge => ({ from: p, to: t.id, kind: "dependsOn" }))),
  ];
  return { nodes, edges, cols: Math.max(...nodes.map((n) => n.col)) + 1, rows: Math.max(next, 1) };
}

/** Where a node's box sits in the drawing, across (horizontal) or down (vertical). */
export function nodeBox(n: { col: number; row: number }, vertical: boolean, size: { w: number; h: number; gapX: number; gapY: number; pad: number }) {
  const across = { x: size.pad + n.col * (size.w + size.gapX), y: size.pad + n.row * (size.h + size.gapY) };
  if (!vertical) return { ...across, w: size.w, h: size.h };
  // Down the page: columns become rows of boxes and rows become columns.
  return { x: size.pad + n.row * (size.w + size.gapY), y: size.pad + n.col * (size.h + size.gapX), w: size.w, h: size.h };
}
