// Phase 177: a project's task dependency diagram (the reference's Task Dependency view), drawn
// as SVG from the layout in lib/projects/dependency-graph.ts. Dashed lines: a milestone of the
// project, a task of a milestone. Solid arrows: a task waits on the one the arrow comes from.
// Every node links to its page; the list after the drawing says the same in words.
import { nodeBox, type Graph, type GraphNode } from "@/lib/projects/dependency-graph";

const SIZE = { w: 220, h: 36, gapX: 64, gapY: 14, pad: 16 };
const KIND_FILL: Record<GraphNode["kind"], string> = { project: "#ede9fe", milestone: "#ffedd5", task: "#e0f2fe" };
const KIND_STROKE: Record<GraphNode["kind"], string> = { project: "#7c3aed", milestone: "#ea580c", task: "#0284c7" };
const KIND_WORD: Record<GraphNode["kind"], string> = { project: "Project", milestone: "Milestone", task: "Task" };
const short = (s: string, n = 25) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function DependencyDiagram({ graph, vertical, hrefOf, label }: { graph: Graph; vertical: boolean; hrefOf: (n: GraphNode) => string; label: string }) {
  const box = new Map(graph.nodes.map((n) => [n.id, nodeBox(n, vertical, SIZE)]));
  const all = [...box.values()];
  const width = Math.max(...all.map((b) => b.x + b.w)) + SIZE.pad;
  const height = Math.max(...all.map((b) => b.y + b.h)) + SIZE.pad;
  // From the trailing side of one box to the leading side of the next.
  const path = (from: string, to: string) => {
    const a = box.get(from)!;
    const b = box.get(to)!;
    if (vertical) {
      const [x1, y1, x2, y2] = [a.x + a.w / 2, a.y + a.h, b.x + b.w / 2, b.y];
      const mid = (y1 + y2) / 2;
      return `M ${x1} ${y1} C ${x1} ${mid}, ${x2} ${mid}, ${x2} ${y2}`;
    }
    const [x1, y1, x2, y2] = [a.x + a.w, a.y + a.h / 2, b.x, b.y + b.h / 2];
    const mid = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
  };
  return (
    <svg role="img" aria-label={label} width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="max-w-none text-slate-500">
      <defs>
        <marker id="dep-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
        </marker>
      </defs>
      {graph.edges.map((e) => (
        <path
          key={`${e.kind}-${e.from}-${e.to}`}
          d={path(e.from, e.to)}
          fill="none"
          stroke="currentColor"
          strokeWidth={e.kind === "dependsOn" ? 1.6 : 1.2}
          strokeDasharray={e.kind === "member" ? "4 4" : undefined}
          markerEnd={e.kind === "dependsOn" ? "url(#dep-arrow)" : undefined}
          data-edge={e.kind}
        />
      ))}
      {graph.nodes.map((n) => {
        const b = box.get(n.id)!;
        return (
          // A plain SVG link (no client routing inside the drawing).
          <a key={n.id} href={hrefOf(n)} aria-label={`${KIND_WORD[n.kind]}: ${n.label}`}>
            <g data-node={n.kind}>
              <title>{`${KIND_WORD[n.kind]}: ${n.label}${n.done ? " (completed)" : ""}`}</title>
              <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={b.h / 2} fill={KIND_FILL[n.kind]} stroke={KIND_STROKE[n.kind]} strokeWidth={n.kind === "project" ? 2 : 1.2} />
              <circle cx={b.x + 16} cy={b.y + b.h / 2} r={6} fill={n.done ? "#16a34a" : KIND_STROKE[n.kind]} />
              {/* Its own drawing area, which cuts a name of wide letters off inside the box (Phase 410). */}
              <svg x={b.x + 30} y={b.y} width={b.w - 40} height={b.h}>
                <text x={0} y={b.h / 2 + 4} fontSize={12} fill="#0f172a" className={n.done ? "line-through" : undefined}>
                  {short(n.label)}
                </text>
              </svg>
            </g>
          </a>
        );
      })}
    </svg>
  );
}

/** The same drawing in words: each task and what it waits on. */
export function DependencyList({ graph, empty = "No task waits on another yet. Add preceding tasks on a task's page." }: { graph: Graph; empty?: string }) {
  const name = new Map(graph.nodes.map((n) => [n.id, n.label]));
  const waits = graph.nodes
    .filter((n) => n.kind === "task")
    .map((n) => ({ id: n.id, task: n.label, on: graph.edges.filter((e) => e.kind === "dependsOn" && e.to === n.id).map((e) => name.get(e.from)!) }))
    .filter((r) => r.on.length);
  if (!waits.length) return <p className="text-sm text-sd-muted">{empty}</p>;
  return (
    <ul aria-label="Task dependencies" className="space-y-1 text-sm">
      {waits.map((r) => (
        <li key={r.id}>
          <span className="font-medium text-slate-900">{r.task}</span> waits on {r.on.join(", ")}
        </li>
      ))}
    </ul>
  );
}
