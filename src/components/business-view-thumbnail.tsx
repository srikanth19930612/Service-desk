// A small drawing of a business view for the Cards layout of the list (server-safe).
import { bounds, edgeLine, layoutGraph, NODE_H, NODE_W, type Point, type ViewLayout, type VisibleGraph } from "@/lib/cmdb/business-view-graph";

export function BusinessViewThumbnail({
  graph,
  layout,
  positions,
  names,
  label,
}: {
  graph: VisibleGraph;
  layout: ViewLayout;
  positions: Record<string, Point>;
  names: Map<string, string>;
  label: string;
}) {
  const pos = layoutGraph(graph, layout, positions);
  const b = bounds(pos.values(), 24);
  // Names are readable only while the drawing is small; larger ones show the shape alone.
  const withNames = graph.nodes.length <= 4;
  return (
    <svg viewBox={`${b.x} ${b.y} ${b.width} ${b.height}`} preserveAspectRatio="xMidYMid meet" className="h-40 w-full" role="img" aria-label={label}>
      {graph.edges.map((e) => {
        const a = pos.get(e.fromId);
        const z = pos.get(e.toId);
        if (!a || !z) return null;
        const l = edgeLine(a, z);
        return <line key={e.id} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} className="stroke-slate-400" strokeWidth={1.25} vectorEffect="non-scaling-stroke" />;
      })}
      {graph.nodes.map((id) => {
        const p = pos.get(id)!;
        const base = id === graph.nodes[0];
        const name = names.get(id) ?? "";
        return (
          <g key={id} transform={`translate(${p.x - NODE_W / 2} ${p.y - NODE_H / 2})`}>
            <rect width={NODE_W} height={NODE_H} rx={10} className={base ? "fill-indigo-100 stroke-indigo-500" : "fill-sd-surface stroke-sd-input"} strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
            {withNames ? (
              <text x={NODE_W / 2} y={NODE_H / 2} textAnchor="middle" dominantBaseline="central" fontSize={15} fontWeight={600} className={base ? "fill-indigo-900" : "fill-sd-text"}>
                {name.length > 17 ? `${name.slice(0, 16)}…` : name}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}
