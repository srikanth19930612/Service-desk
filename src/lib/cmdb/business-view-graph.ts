// Business views (CMDB > Business views): which CIs a view shows and where they sit.
// Pure functions, shared by the canvas, the card thumbnails and the exports, so the
// three always agree on the picture.

export type ViewLayout = "FREE" | "LEFT_RIGHT" | "TOP_DOWN";
export const VIEW_LAYOUTS: { value: ViewLayout; label: string }[] = [
  { value: "FREE", label: "Free" },
  { value: "LEFT_RIGHT", label: "Left to right" },
  { value: "TOP_DOWN", label: "Top down" },
];

/** A relationship as the view draws it: `label` reads from the source ("Hosts"), `inverse` from the target. */
export type ViewEdge = { id: string; fromId: string; toId: string; label: string; inverse: string };
export type Point = { x: number; y: number };

/** At most this many CIs in one view; past it, expanding adds no more and the view says so. */
export const MAX_VIEW_CIS = 200;
/** At most this many relationships are read for one CI. */
export const MAX_CI_EDGES = 100;

export const NODE_W = 196;
export const NODE_H = 54;

export type VisibleGraph = {
  /** CI ids in the order they were reached, the base CI first. */
  nodes: string[];
  edges: ViewEdge[];
  /** How each CI was reached (the drawing's tree); the base CI has none. */
  parent: Map<string, string>;
  depth: Map<string, number>;
  /** True when MAX_VIEW_CIS stopped the walk. */
  capped: boolean;
};

/**
 * The CIs the view shows: the base CI, and every CI related to a shown CI that is expanded.
 * `edgesOf` gives an expanded CI's relationships (undefined while not loaded). A CI stays
 * expanded in the saved view even when nothing leads to it any more; it is just not drawn.
 */
export function visibleGraph(baseId: string, expanded: Iterable<string>, edgesOf: (ciId: string) => ViewEdge[] | undefined, cap = MAX_VIEW_CIS): VisibleGraph {
  const open = new Set(expanded);
  const nodes = [baseId];
  const shown = new Set(nodes);
  const parent = new Map<string, string>();
  const depth = new Map([[baseId, 0]]);
  const edges = new Map<string, ViewEdge>();
  let capped = false;
  for (let i = 0; i < nodes.length; i++) {
    const at = nodes[i];
    if (!open.has(at)) continue;
    for (const e of edgesOf(at) ?? []) {
      const other = e.fromId === at ? e.toId : e.fromId;
      if (other === at) continue;
      if (!shown.has(other)) {
        if (nodes.length >= cap) {
          capped = true;
          continue;
        }
        shown.add(other);
        nodes.push(other);
        parent.set(other, at);
        depth.set(other, depth.get(at)! + 1);
      }
      edges.set(e.id, e);
    }
  }
  return { nodes, edges: [...edges.values()], parent, depth, capped };
}

function childrenOf(graph: VisibleGraph) {
  const kids = new Map<string, string[]>();
  for (const id of graph.nodes) {
    const p = graph.parent.get(id);
    if (p) kids.set(p, [...(kids.get(p) ?? []), id]);
  }
  return kids;
}

/** A tidy tree: leaves in order along one axis, each parent centred on its children. */
function treeLayout(graph: VisibleGraph, direction: "LEFT_RIGHT" | "TOP_DOWN") {
  const kids = childrenOf(graph);
  const slot = new Map<string, number>();
  let next = 0;
  const place = (id: string): number => {
    const c = kids.get(id) ?? [];
    if (!c.length) {
      slot.set(id, next++);
      return slot.get(id)!;
    }
    const spots = c.map(place);
    const mid = (spots[0] + spots[spots.length - 1]) / 2;
    slot.set(id, mid);
    return mid;
  };
  place(graph.nodes[0]);
  const out = new Map<string, Point>();
  for (const id of graph.nodes) {
    const d = graph.depth.get(id) ?? 0;
    const s = slot.get(id) ?? 0;
    out.set(id, direction === "LEFT_RIGHT" ? { x: d * (NODE_W + 96), y: s * (NODE_H + 28) } : { x: s * (NODE_W + 28), y: d * (NODE_H + 88) });
  }
  return out;
}

/** The base CI in the middle, each branch in a wedge sized by how many CIs end it. */
function radialLayout(graph: VisibleGraph) {
  const kids = childrenOf(graph);
  const leaves = new Map<string, number>();
  const count = (id: string): number => {
    const c = kids.get(id) ?? [];
    const n = c.length ? c.reduce((sum, k) => sum + count(k), 0) : 1;
    leaves.set(id, n);
    return n;
  };
  const base = graph.nodes[0];
  count(base);
  const out = new Map<string, Point>([[base, { x: 0, y: 0 }]]);
  const ring = 220;
  const spread = (id: string, from: number, to: number) => {
    const c = kids.get(id) ?? [];
    const total = c.reduce((sum, k) => sum + leaves.get(k)!, 0);
    let a = from;
    for (const k of c) {
      const share = ((to - from) * leaves.get(k)!) / total;
      const angle = a + share / 2;
      const r = ring * (graph.depth.get(k) ?? 1);
      // Wider than tall, like the boxes.
      out.set(k, { x: Math.round(r * Math.cos(angle) * 1.35), y: Math.round(r * Math.sin(angle)) });
      spread(k, a, a + share);
      a += share;
    }
  };
  spread(base, -Math.PI / 2, (3 * Math.PI) / 2);
  return out;
}

/**
 * Where each shown CI sits (its box's centre). The tree layouts ignore saved places; the
 * free layout uses them, and puts a CI not placed yet where the fan around the base CI
 * would, relative to the CI it was reached from, so newly expanded CIs open beside it.
 */
export function layoutGraph(graph: VisibleGraph, layout: ViewLayout, saved: Record<string, Point> = {}): Map<string, Point> {
  if (layout !== "FREE") return treeLayout(graph, layout);
  const fan = radialLayout(graph);
  const out = new Map<string, Point>();
  for (const id of graph.nodes) {
    const own = saved[id];
    if (own) {
      out.set(id, own);
      continue;
    }
    const p = graph.parent.get(id);
    const at = fan.get(id)!;
    if (!p) {
      out.set(id, at);
      continue;
    }
    const pFan = fan.get(p)!;
    const pNow = out.get(p)!;
    out.set(id, { x: pNow.x + at.x - pFan.x, y: pNow.y + at.y - pFan.y });
  }
  return out;
}

/** The drawing's extent with a margin around the boxes. */
export function bounds(points: Iterable<Point>, margin = 32) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x - NODE_W / 2);
    minY = Math.min(minY, p.y - NODE_H / 2);
    maxX = Math.max(maxX, p.x + NODE_W / 2);
    maxY = Math.max(maxY, p.y + NODE_H / 2);
  }
  if (minX === Infinity) return { x: 0, y: 0, width: NODE_W + 2 * margin, height: NODE_H + 2 * margin };
  return { x: minX - margin, y: minY - margin, width: maxX - minX + 2 * margin, height: maxY - minY + 2 * margin };
}

/** Where the line from the centre `from` towards the centre `to` leaves the box around `from`. */
export function boxExit(from: Point, to: Point, w = NODE_W, h = NODE_H): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (!dx && !dy) return from;
  const s = Math.min(dx ? w / 2 / Math.abs(dx) : Infinity, dy ? h / 2 / Math.abs(dy) : Infinity);
  return { x: from.x + dx * s, y: from.y + dy * s };
}

/** A relationship's line, from box edge to box edge, with the middle for its label. */
export function edgeLine(a: Point, b: Point) {
  const start = boxExit(a, b);
  const end = boxExit(b, a);
  return { x1: start.x, y1: start.y, x2: end.x, y2: end.y, mx: (start.x + end.x) / 2, my: (start.y + end.y) / 2 };
}

export type SavedLayout = { expanded: string[]; positions: Record<string, Point> };

/**
 * What a save stores. The saver changes only what they were shown (`shown`); entries for
 * CIs they never saw (outside their CMDB access, or behind a CI they cannot see) are kept
 * as they were, so a person with narrower access cannot wipe out another's layout.
 */
export function mergeLayout(saved: SavedLayout, posted: SavedLayout, shown: Iterable<string>): SavedLayout {
  const seen = new Set(shown);
  const expanded = [...new Set([...posted.expanded.filter((id) => seen.has(id)), ...saved.expanded.filter((id) => !seen.has(id))])];
  const positions: Record<string, Point> = {};
  for (const [id, p] of Object.entries(saved.positions)) if (!seen.has(id)) positions[id] = p;
  for (const [id, p] of Object.entries(posted.positions)) if (seen.has(id)) positions[id] = p;
  return { expanded, positions };
}

/** Reads stored positions, dropping anything that is not a pair of finite numbers. */
export function readPositions(value: unknown): Record<string, Point> {
  const out: Record<string, Point> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [id, p] of Object.entries(value as Record<string, unknown>)) {
    if (!p || typeof p !== "object") continue;
    const { x, y } = p as { x?: unknown; y?: unknown };
    if (typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y)) {
      out[id] = { x: Math.round(Math.max(-100_000, Math.min(100_000, x))), y: Math.round(Math.max(-100_000, Math.min(100_000, y))) };
    }
  }
  return out;
}
